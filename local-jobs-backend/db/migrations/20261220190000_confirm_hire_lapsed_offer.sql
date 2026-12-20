-- migrate:up
-- confirm_hire answers outcome 'lapsed' when the worker accepts an employer confirmation older than 7 days,
-- and clears that confirmation the way expire-hire-offers does (QE-05).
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
  IF v_app.status = 'rejected' AND v_app.closed_reason = 'job_filled' THEN RAISE EXCEPTION 'JOB_FILLED'; END IF;
  IF v_app.status NOT IN ('pending', 'shortlisted') THEN RAISE EXCEPTION 'NOT_HIREABLE'; END IF;
  IF v_job.status IN ('filled', 'closed') THEN RAISE EXCEPTION 'JOB_FILLED'; END IF;

  -- An offer the worker leaves for a week lapses (QE-05). This is an outcome, not a RAISE, so the clearing
  -- commits; the nightly expire-hire-offers job would otherwise be the only thing to clear it.
  IF NOT v_by_employer AND v_app.hire_confirmed_by_worker_at IS NULL
     AND v_app.hire_confirmed_by_employer_at < pg_catalog.now() - interval '7 days' THEN
    UPDATE public.applications SET hire_confirmed_by_employer_at = NULL, updated_at = pg_catalog.now() WHERE id = v_app.id;
    RETURN QUERY SELECT 'lapsed', false, v_app.worker_id, v_job.employer_id, v_job.id, false;
    RETURN;
  END IF;

  IF v_by_employer AND v_app.hire_confirmed_by_employer_at IS NULL THEN
    v_app.hire_confirmed_by_employer_at := pg_catalog.now(); v_new := true;
  ELSIF NOT v_by_employer AND v_app.hire_confirmed_by_worker_at IS NULL THEN
    v_app.hire_confirmed_by_worker_at := pg_catalog.now(); v_new := true;
  END IF;

  IF v_app.hire_confirmed_by_employer_at IS NOT NULL AND v_app.hire_confirmed_by_worker_at IS NOT NULL THEN
    IF v_job.status <> 'open' THEN RAISE EXCEPTION 'JOB_NOT_OPEN'; END IF;
    IF v_job.vacancies_filled >= coalesce(v_job.vacancies, 1) THEN RAISE EXCEPTION 'JOB_FILLED'; END IF;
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

REVOKE EXECUTE ON FUNCTION public.confirm_hire(text, text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.confirm_hire(text, text) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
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
  IF v_app.status = 'rejected' AND v_app.closed_reason = 'job_filled' THEN RAISE EXCEPTION 'JOB_FILLED'; END IF;
  IF v_app.status NOT IN ('pending', 'shortlisted') THEN RAISE EXCEPTION 'NOT_HIREABLE'; END IF;
  IF v_job.status IN ('filled', 'closed') THEN RAISE EXCEPTION 'JOB_FILLED'; END IF;

  IF v_by_employer AND v_app.hire_confirmed_by_employer_at IS NULL THEN
    v_app.hire_confirmed_by_employer_at := pg_catalog.now(); v_new := true;
  ELSIF NOT v_by_employer AND v_app.hire_confirmed_by_worker_at IS NULL THEN
    v_app.hire_confirmed_by_worker_at := pg_catalog.now(); v_new := true;
  END IF;

  IF v_app.hire_confirmed_by_employer_at IS NOT NULL AND v_app.hire_confirmed_by_worker_at IS NOT NULL THEN
    IF v_job.status <> 'open' THEN RAISE EXCEPTION 'JOB_NOT_OPEN'; END IF;
    IF v_job.vacancies_filled >= coalesce(v_job.vacancies, 1) THEN RAISE EXCEPTION 'JOB_FILLED'; END IF;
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

REVOKE EXECUTE ON FUNCTION public.confirm_hire(text, text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.confirm_hire(text, text) TO localjobs_app;
  END IF;
END $$;
