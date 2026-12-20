-- migrate:up
-- Wave 4, L2.
-- #6: apply_to_job counted the daily application limit per UTC day, so it reset at 05:30 IST. It now uses the IST day.
-- #5: jobs expire. A job that goes open with no expiry date, or one already past, gets LIMITS.JOB_DEFAULT_LIFETIME_DAYS
--     (30) from now; the expire-jobs worker task closes open jobs past it; apply refuses them meanwhile.
--     Errors are unchanged: NOT_FOUND, JOB_NOT_OPEN, ALREADY_APPLIED, DAILY_LIMIT_REACHED.

CREATE OR REPLACE FUNCTION public.apply_to_job(
  p_job_id text,
  p_worker_id text,
  p_cover_letter text,
  p_expected_salary numeric,
  p_daily_limit integer
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_status text;
  v_employer_id text;
  v_expiry timestamptz;
  -- #6: the daily limit resets at midnight IST, like every other daily limit.
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_count integer;
  v_application_id text;
  v_existing_status text;
BEGIN
  -- Lock order is application, then job, the same as confirm_hire().
  PERFORM 1 FROM public.applications WHERE job_id = p_job_id AND worker_id = p_worker_id FOR UPDATE;

  -- NO KEY UPDATE is the lock the application_count trigger takes anyway. The old FOR SHARE let two
  -- applicants hold the job together and then both wait to upgrade it: a deadlock (40P01). Now they queue.
  SELECT status, employer_id, expiry_date INTO v_status, v_employer_id, v_expiry FROM public.jobs
   WHERE id = p_job_id AND deleted_at IS NULL
     FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  -- #5: a job past its expiry is closed by the daily expire-jobs task; until then it already takes no applicants.
  IF v_status <> 'open' OR v_expiry <= now() THEN
    RAISE EXCEPTION 'JOB_NOT_OPEN';
  END IF;
  -- A banned, removed or rejected employer's jobs are not open to applicants, whatever the job row says.
  IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_employer_id AND (u.deleted_at IS NOT NULL OR u.is_active IS FALSE))
     OR EXISTS (SELECT 1 FROM public.employer_profiles ep WHERE ep.user_id = v_employer_id AND ep.verification_status = 'rejected') THEN
    RAISE EXCEPTION 'JOB_NOT_OPEN';
  END IF;

  SELECT id, status INTO v_application_id, v_existing_status FROM public.applications
   WHERE job_id = p_job_id AND worker_id = p_worker_id;
  IF v_application_id IS NOT NULL AND v_existing_status <> 'withdrawn' THEN
    RAISE EXCEPTION 'ALREADY_APPLIED';
  END IF;

  IF p_daily_limit IS NULL OR p_daily_limit < 1 THEN
    RAISE EXCEPTION 'DAILY_LIMIT_REACHED';
  END IF;

  -- The upsert locks the worker's counter row for today; the WHERE makes the
  -- increment conditional, so a full counter returns no row.
  INSERT INTO public.application_limits AS l (worker_id, application_date, application_count)
  VALUES (p_worker_id, v_today, 1)
  ON CONFLICT (worker_id, application_date)
  DO UPDATE SET application_count = l.application_count + 1
          WHERE l.application_count < p_daily_limit
  RETURNING application_count INTO v_count;

  IF v_count IS NULL THEN
    RAISE EXCEPTION 'DAILY_LIMIT_REACHED';
  END IF;

  IF v_application_id IS NOT NULL THEN
    -- Applying again after a withdrawal revives the same row as a fresh application.
    UPDATE public.applications
       SET status = 'pending', cover_letter = p_cover_letter, expected_salary = p_expected_salary,
           applied_at = now(), status_updated_at = now(), updated_at = now(), closed_reason = NULL, employer_notes = NULL,
           hire_confirmed_by_employer_at = NULL, hire_confirmed_by_worker_at = NULL, hired_at = NULL
     WHERE id = v_application_id;
    RETURN v_application_id;
  END IF;

  INSERT INTO public.applications (job_id, worker_id, cover_letter, expected_salary, status)
  VALUES (p_job_id, p_worker_id, p_cover_letter, p_expected_salary, 'pending')
  RETURNING id INTO v_application_id;

  RETURN v_application_id;
END;
$$;

-- Every path that makes a job open (post, template, employer reopen, admin approve or restore) passes through here, so
-- none can publish a job that never expires or one the next expire-jobs run would close at once.
-- 30 days is LIMITS.JOB_DEFAULT_LIFETIME_DAYS (src/domain/constants.ts); change both together.
CREATE OR REPLACE FUNCTION public.jobs_default_expiry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'open'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'open')
     AND (NEW.expiry_date IS NULL OR NEW.expiry_date <= pg_catalog.now()) THEN
    NEW.expiry_date := pg_catalog.now() + interval '30 days';
  END IF;
  RETURN NEW;
END;
$$;

-- A trigger function: nobody calls it directly.
REVOKE EXECUTE ON FUNCTION public.jobs_default_expiry() FROM PUBLIC;

DROP TRIGGER IF EXISTS jobs_default_expiry ON public.jobs;
CREATE TRIGGER jobs_default_expiry
  BEFORE INSERT OR UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_default_expiry();

-- Backfill (supervisor rule): open jobs with no expiry, or one already past, get the later of their natural expiry and
-- 14 days from now, so no job closes on deploy day and every employer has two weeks to extend.
UPDATE public.jobs
   SET expiry_date = greatest(created_at + interval '30 days', now() + interval '14 days')
 WHERE status = 'open' AND deleted_at IS NULL AND (expiry_date IS NULL OR expiry_date <= now());

-- The daily task's scan: open jobs by expiry.
CREATE INDEX IF NOT EXISTS idx_jobs_open_expiry ON public.jobs (expiry_date) WHERE status = 'open' AND deleted_at IS NULL;

-- migrate:down
-- The backfilled dates stay: they are valid expiry dates either way.
DROP INDEX IF EXISTS public.idx_jobs_open_expiry;
DROP TRIGGER IF EXISTS jobs_default_expiry ON public.jobs;
DROP FUNCTION IF EXISTS public.jobs_default_expiry();

CREATE OR REPLACE FUNCTION public.apply_to_job(
  p_job_id text,
  p_worker_id text,
  p_cover_letter text,
  p_expected_salary numeric,
  p_daily_limit integer
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_status text;
  v_employer_id text;
  v_today date := (now() AT TIME ZONE 'UTC')::date;
  v_count integer;
  v_application_id text;
  v_existing_status text;
BEGIN
  -- Lock order is application, then job, the same as confirm_hire().
  PERFORM 1 FROM public.applications WHERE job_id = p_job_id AND worker_id = p_worker_id FOR UPDATE;

  -- NO KEY UPDATE is the lock the application_count trigger takes anyway. The old FOR SHARE let two
  -- applicants hold the job together and then both wait to upgrade it: a deadlock (40P01). Now they queue.
  SELECT status, employer_id INTO v_status, v_employer_id FROM public.jobs
   WHERE id = p_job_id AND deleted_at IS NULL
     FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF v_status <> 'open' THEN
    RAISE EXCEPTION 'JOB_NOT_OPEN';
  END IF;
  -- A banned, removed or rejected employer's jobs are not open to applicants, whatever the job row says.
  IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_employer_id AND (u.deleted_at IS NOT NULL OR u.is_active IS FALSE))
     OR EXISTS (SELECT 1 FROM public.employer_profiles ep WHERE ep.user_id = v_employer_id AND ep.verification_status = 'rejected') THEN
    RAISE EXCEPTION 'JOB_NOT_OPEN';
  END IF;

  SELECT id, status INTO v_application_id, v_existing_status FROM public.applications
   WHERE job_id = p_job_id AND worker_id = p_worker_id;
  IF v_application_id IS NOT NULL AND v_existing_status <> 'withdrawn' THEN
    RAISE EXCEPTION 'ALREADY_APPLIED';
  END IF;

  IF p_daily_limit IS NULL OR p_daily_limit < 1 THEN
    RAISE EXCEPTION 'DAILY_LIMIT_REACHED';
  END IF;

  -- The upsert locks the worker's counter row for today; the WHERE makes the
  -- increment conditional, so a full counter returns no row.
  INSERT INTO public.application_limits AS l (worker_id, application_date, application_count)
  VALUES (p_worker_id, v_today, 1)
  ON CONFLICT (worker_id, application_date)
  DO UPDATE SET application_count = l.application_count + 1
          WHERE l.application_count < p_daily_limit
  RETURNING application_count INTO v_count;

  IF v_count IS NULL THEN
    RAISE EXCEPTION 'DAILY_LIMIT_REACHED';
  END IF;

  IF v_application_id IS NOT NULL THEN
    -- Applying again after a withdrawal revives the same row as a fresh application.
    UPDATE public.applications
       SET status = 'pending', cover_letter = p_cover_letter, expected_salary = p_expected_salary,
           applied_at = now(), status_updated_at = now(), updated_at = now(), closed_reason = NULL, employer_notes = NULL,
           hire_confirmed_by_employer_at = NULL, hire_confirmed_by_worker_at = NULL, hired_at = NULL
     WHERE id = v_application_id;
    RETURN v_application_id;
  END IF;

  INSERT INTO public.applications (job_id, worker_id, cover_letter, expected_salary, status)
  VALUES (p_job_id, p_worker_id, p_cover_letter, p_expected_salary, 'pending')
  RETURNING id INTO v_application_id;

  RETURN v_application_id;
END;
$$;
