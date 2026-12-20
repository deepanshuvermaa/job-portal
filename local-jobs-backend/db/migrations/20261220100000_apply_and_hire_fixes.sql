-- migrate:up
-- QA fixes for applications (W-01, W-02, A-03, E-06): apply_to_job no longer deadlocks, lets a worker apply
-- again after withdrawing, and refuses jobs of an employer who is banned, removed or rejected; confirm_hire
-- answers JOB_FILLED for a job that filled meanwhile.
-- Errors: NOT_FOUND, JOB_NOT_OPEN, ALREADY_APPLIED (a live application exists), DAILY_LIMIT_REACHED.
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

-- Errors: NOT_FOUND (no such application, or the actor is neither party), NOT_HIREABLE (rejected or
-- withdrawn), JOB_NOT_OPEN (the job is not open), JOB_FILLED (the job filled or closed, or the application
-- was closed because it did).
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

-- migrate:down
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
  v_today date := (now() AT TIME ZONE 'UTC')::date;
  v_count integer;
  v_application_id text;
BEGIN
  -- FOR SHARE: the job cannot be closed underneath us, other applicants are not
  -- blocked. A soft-deleted job does not exist as far as applicants are concerned.
  SELECT status INTO v_status FROM public.jobs
   WHERE id = p_job_id AND deleted_at IS NULL
     FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF v_status <> 'open' THEN
    RAISE EXCEPTION 'JOB_NOT_OPEN';
  END IF;

  IF EXISTS (SELECT 1 FROM public.applications WHERE job_id = p_job_id AND worker_id = p_worker_id) THEN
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

  INSERT INTO public.applications (job_id, worker_id, cover_letter, expected_salary, status)
  VALUES (p_job_id, p_worker_id, p_cover_letter, p_expected_salary, 'pending')
  ON CONFLICT (job_id, worker_id) DO NOTHING
  RETURNING id INTO v_application_id;

  IF v_application_id IS NULL THEN
    -- Lost a race with a concurrent apply; raising also undoes the counter bump.
    RAISE EXCEPTION 'ALREADY_APPLIED';
  END IF;

  RETURN v_application_id;
END;
$$;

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
