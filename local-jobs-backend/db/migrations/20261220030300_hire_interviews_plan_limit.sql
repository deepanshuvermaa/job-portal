-- migrate:up
-- The hire loop (docs/WAVE2_DESIGN.md §4): both-sides hire confirmation, interview responses, refunds for
-- cancelled interviews and no-shows, and the active-job limit. Every state transition is one function,
-- so a caller never reads, decides and writes in separate steps.

ALTER TABLE public.scheduled_interviews
  ADD COLUMN IF NOT EXISTS worker_response text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS reschedule_note text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'scheduled_interviews_worker_response_check') THEN
    ALTER TABLE public.scheduled_interviews ADD CONSTRAINT scheduled_interviews_worker_response_check
      CHECK (worker_response IN ('pending', 'accepted', 'declined', 'reschedule_requested'));
  END IF;
END $$;
-- The reminder job scans scheduled interviews by slot time.
CREATE INDEX IF NOT EXISTS idx_interviews_scheduled_at ON public.scheduled_interviews (scheduled_at) WHERE status = 'scheduled';

ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS hire_confirmed_by_employer_at timestamptz,
  ADD COLUMN IF NOT EXISTS hire_confirmed_by_worker_at timestamptz;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS vacancies_filled integer NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'jobs_vacancies_filled_check') THEN
    ALTER TABLE public.jobs ADD CONSTRAINT jobs_vacancies_filled_check CHECK (vacancies_filled >= 0);
  END IF;
END $$;

-- Hires made before two-sided confirmation count as confirmed by both.
UPDATE public.applications
   SET hire_confirmed_by_employer_at = coalesce(hire_confirmed_by_employer_at, hired_at, status_updated_at),
       hire_confirmed_by_worker_at = coalesce(hire_confirmed_by_worker_at, hired_at, status_updated_at)
 WHERE status = 'hired' AND hire_confirmed_by_employer_at IS NULL AND hire_confirmed_by_worker_at IS NULL;
UPDATE public.jobs j SET vacancies_filled = h.n
  FROM (SELECT job_id, count(*)::integer AS n FROM public.applications WHERE status = 'hired' GROUP BY job_id) h
 WHERE j.id = h.job_id AND j.vacancies_filled = 0;

-- Records one side's hire confirmation. Idempotent per side. When the second side confirms, the
-- application becomes hired, the job's filled count goes up and the job closes as 'filled' once full.
-- outcome is 'waiting' or 'hired'; newly_confirmed is false on a repeat call, so callers notify once.
-- Errors: NOT_FOUND (no such application, or the actor is neither party), NOT_HIREABLE (rejected or
-- withdrawn), JOB_NOT_OPEN (the job has no vacancy left).
CREATE OR REPLACE FUNCTION public.confirm_hire(p_application_id text, p_actor_id text)
RETURNS TABLE (outcome text, newly_confirmed boolean, worker_id text, employer_id text, job_id text, job_filled boolean)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_job public.jobs%ROWTYPE;
  v_by_employer boolean;
  v_new boolean := false;
  v_filled boolean := false;
BEGIN
  SELECT * INTO v_app FROM public.applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  -- The job row serialises confirmations that compete for the last vacancy.
  SELECT * INTO v_job FROM public.jobs WHERE id = v_app.job_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  v_by_employer := (p_actor_id = v_job.employer_id);
  IF NOT v_by_employer AND p_actor_id IS DISTINCT FROM v_app.worker_id THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF v_app.status = 'hired' THEN
    RETURN QUERY SELECT 'hired', false, v_app.worker_id, v_job.employer_id, v_job.id, v_job.status = 'filled';
    RETURN;
  END IF;
  IF v_app.status NOT IN ('pending', 'shortlisted') THEN RAISE EXCEPTION 'NOT_HIREABLE'; END IF;

  IF v_by_employer AND v_app.hire_confirmed_by_employer_at IS NULL THEN
    v_app.hire_confirmed_by_employer_at := pg_catalog.now(); v_new := true;
  ELSIF NOT v_by_employer AND v_app.hire_confirmed_by_worker_at IS NULL THEN
    v_app.hire_confirmed_by_worker_at := pg_catalog.now(); v_new := true;
  END IF;

  IF v_app.hire_confirmed_by_employer_at IS NOT NULL AND v_app.hire_confirmed_by_worker_at IS NOT NULL THEN
    IF v_job.status <> 'open' OR v_job.vacancies_filled >= coalesce(v_job.vacancies, 1) THEN RAISE EXCEPTION 'JOB_NOT_OPEN'; END IF;
    v_filled := v_job.vacancies_filled + 1 >= coalesce(v_job.vacancies, 1);
    UPDATE public.jobs SET vacancies_filled = vacancies_filled + 1, status = CASE WHEN v_filled THEN 'filled' ELSE status END
     WHERE id = v_job.id;
    UPDATE public.applications
       SET status = 'hired', hired_at = pg_catalog.now(), status_updated_at = pg_catalog.now(),
           hire_confirmed_by_employer_at = v_app.hire_confirmed_by_employer_at,
           hire_confirmed_by_worker_at = v_app.hire_confirmed_by_worker_at
     WHERE id = v_app.id;
    RETURN QUERY SELECT 'hired', v_new, v_app.worker_id, v_job.employer_id, v_job.id, v_filled;
    RETURN;
  END IF;

  UPDATE public.applications
     SET hire_confirmed_by_employer_at = v_app.hire_confirmed_by_employer_at,
         hire_confirmed_by_worker_at = v_app.hire_confirmed_by_worker_at
   WHERE id = v_app.id;
  RETURN QUERY SELECT 'waiting', v_new, v_app.worker_id, v_job.employer_id, v_job.id, false;
END;
$$;

-- Employer cancels a scheduled interview. Before the slot starts the credit spent on it comes back;
-- ref_id is the interview id, so the refund is applied once even if a no-show refund also exists.
-- Repeating the call on a cancelled interview changes nothing. Errors: NOT_FOUND, INTERVIEW_CLOSED.
CREATE OR REPLACE FUNCTION public.cancel_interview(p_interview_id uuid, p_employer_id text)
RETURNS TABLE (refunded boolean, worker_id text, job_id text)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_i public.scheduled_interviews%ROWTYPE;
  v_refund boolean;
BEGIN
  SELECT * INTO v_i FROM public.scheduled_interviews WHERE id = p_interview_id AND employer_id = p_employer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_i.status = 'cancelled' THEN
    RETURN QUERY SELECT false, v_i.worker_id, v_i.job_id;
    RETURN;
  END IF;
  IF v_i.status <> 'scheduled' THEN RAISE EXCEPTION 'INTERVIEW_CLOSED'; END IF;

  UPDATE public.scheduled_interviews SET status = 'cancelled' WHERE id = v_i.id;
  v_refund := pg_catalog.now() < v_i.scheduled_at
    AND EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason = 'interview_spend' AND ref_id = v_i.id::text)
    AND NOT EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason IN ('interview_refund', 'no_show_refund') AND ref_id = v_i.id::text);
  IF v_refund THEN
    PERFORM public.refund_credit(v_i.employer_id, 'interview_refund', v_i.id::text);
  END IF;
  RETURN QUERY SELECT v_refund, v_i.worker_id, v_i.job_id;
END;
$$;

-- Employer reports a no-show: from the slot start until 48 h after it, at most 2 refunded per employer per
-- calendar month (IST). The credits row lock serialises the count. Repeating the call changes nothing.
-- Errors: NOT_FOUND, INTERVIEW_CLOSED (not scheduled), NO_SHOW_WINDOW, NO_SHOW_LIMIT.
CREATE OR REPLACE FUNCTION public.mark_no_show(p_interview_id uuid, p_employer_id text)
RETURNS TABLE (refunded boolean, worker_id text, job_id text)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_i public.scheduled_interviews%ROWTYPE;
  v_month_start timestamptz := date_trunc('month', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  v_refund boolean;
BEGIN
  SELECT * INTO v_i FROM public.scheduled_interviews WHERE id = p_interview_id AND employer_id = p_employer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_i.status = 'no-show' THEN
    RETURN QUERY SELECT false, v_i.worker_id, v_i.job_id;
    RETURN;
  END IF;
  IF v_i.status <> 'scheduled' THEN RAISE EXCEPTION 'INTERVIEW_CLOSED'; END IF;
  IF pg_catalog.now() < v_i.scheduled_at OR pg_catalog.now() > v_i.scheduled_at + interval '48 hours' THEN
    RAISE EXCEPTION 'NO_SHOW_WINDOW';
  END IF;

  PERFORM 1 FROM public.credits WHERE employer_id = p_employer_id FOR UPDATE;
  IF (SELECT count(*) FROM public.credit_ledger
       WHERE employer_id = p_employer_id AND reason = 'no_show_refund' AND created_at >= v_month_start) >= 2 THEN
    RAISE EXCEPTION 'NO_SHOW_LIMIT';
  END IF;

  UPDATE public.scheduled_interviews SET status = 'no-show' WHERE id = v_i.id;
  v_refund := EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason = 'interview_spend' AND ref_id = v_i.id::text)
    AND NOT EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason IN ('interview_refund', 'no_show_refund') AND ref_id = v_i.id::text);
  IF v_refund THEN
    PERFORM public.refund_credit(v_i.employer_id, 'no_show_refund', v_i.id::text);
  END IF;
  RETURN QUERY SELECT v_refund, v_i.worker_id, v_i.job_id;
END;
$$;

-- Raises PLAN_LIMIT when the employer already has as many active (open or awaiting approval) jobs as
-- their plan allows. The best active subscription sets the limit; otherwise 3 for verified employers and
-- 1 for unverified ones. The employer's user row is the lock, so two concurrent posts cannot both fit
-- into the last slot. The jobs repository calls it in the transaction that inserts or reopens a job.
CREATE OR REPLACE FUNCTION public.assert_job_slot(p_employer_id text)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_limit integer;
BEGIN
  PERFORM 1 FROM public.users WHERE id = p_employer_id FOR UPDATE;
  SELECT greatest(
           CASE WHEN EXISTS (SELECT 1 FROM public.employer_profiles ep
                              WHERE ep.user_id = p_employer_id AND ep.verification_status = 'approved') THEN 3 ELSE 1 END,
           coalesce((SELECT max(s.max_active_jobs) FROM public.subscriptions s
                      WHERE s.employer_id = p_employer_id AND s.status = 'active'
                        AND (s.expires_at IS NULL OR s.expires_at > pg_catalog.now())), 0))
    INTO v_limit;
  IF (SELECT count(*) FROM public.jobs
       WHERE employer_id = p_employer_id AND status IN ('open', 'draft') AND deleted_at IS NULL) >= v_limit THEN
    RAISE EXCEPTION 'PLAN_LIMIT';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_hire(text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.cancel_interview(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.mark_no_show(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assert_job_slot(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.confirm_hire(text, text) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.cancel_interview(uuid, text) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.mark_no_show(uuid, text) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.assert_job_slot(text) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
DROP FUNCTION IF EXISTS public.assert_job_slot(text);
DROP FUNCTION IF EXISTS public.mark_no_show(uuid, text);
DROP FUNCTION IF EXISTS public.cancel_interview(uuid, text);
DROP FUNCTION IF EXISTS public.confirm_hire(text, text);
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_vacancies_filled_check;
ALTER TABLE public.jobs DROP COLUMN IF EXISTS vacancies_filled;
ALTER TABLE public.applications DROP COLUMN IF EXISTS hire_confirmed_by_worker_at, DROP COLUMN IF EXISTS hire_confirmed_by_employer_at;
DROP INDEX IF EXISTS public.idx_interviews_scheduled_at;
ALTER TABLE public.scheduled_interviews DROP CONSTRAINT IF EXISTS scheduled_interviews_worker_response_check;
ALTER TABLE public.scheduled_interviews DROP COLUMN IF EXISTS reschedule_note, DROP COLUMN IF EXISTS responded_at, DROP COLUMN IF EXISTS worker_response;
