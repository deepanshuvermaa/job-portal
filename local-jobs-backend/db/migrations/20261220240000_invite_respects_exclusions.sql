-- migrate:up
-- Invites respect admin exclusions: send_job_invite refuses a worker an admin hid from this job's suggestions
-- (job_match_exclusions, 20261220220000) with WORKER_EXCLUDED. An invite already sent stays a no-op (created = false).
CREATE OR REPLACE FUNCTION public.send_job_invite(p_employer_id text, p_job_id text, p_worker_id text, p_daily_limit integer DEFAULT 20)
RETURNS TABLE (invite_id uuid, created boolean)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_score integer;
  v_day_start timestamptz;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('job_invite:' || p_employer_id, 0));

  SELECT ji.id INTO v_id FROM public.job_invites ji WHERE ji.job_id = p_job_id AND ji.worker_id = p_worker_id;
  IF FOUND THEN
    RETURN QUERY SELECT v_id, false;
    RETURN;
  END IF;

  SELECT m.score INTO v_score
    FROM public.jobs j
    JOIN public.worker_profiles w ON w.user_id = p_worker_id AND w.deleted_at IS NULL AND w.verification_status <> 'rejected'
    JOIN public.users u ON u.id = w.user_id AND u.role = 'worker' AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL
   CROSS JOIN LATERAL public.match_score(j, w) m
   WHERE j.id = p_job_id AND j.employer_id = p_employer_id AND j.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = p_job_id AND j.status = 'open') THEN RAISE EXCEPTION 'JOB_NOT_OPEN'; END IF;
  -- An admin hid this worker from the job's suggestions (job_match_exclusions): the employer cannot invite them either.
  IF EXISTS (SELECT 1 FROM public.job_match_exclusions x WHERE x.job_id = p_job_id AND x.worker_id = p_worker_id) THEN
    RAISE EXCEPTION 'WORKER_EXCLUDED';
  END IF;
  IF EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = p_job_id AND a.worker_id = p_worker_id AND a.status <> 'withdrawn') THEN
    RAISE EXCEPTION 'ALREADY_APPLIED';
  END IF;

  v_day_start := pg_catalog.date_trunc('day', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  IF (SELECT pg_catalog.count(*) FROM public.job_invites ji WHERE ji.employer_id = p_employer_id AND ji.created_at >= v_day_start) >= p_daily_limit THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  INSERT INTO public.job_invites (job_id, worker_id, employer_id, score) VALUES (p_job_id, p_worker_id, p_employer_id, v_score)
  RETURNING id INTO v_id;
  RETURN QUERY SELECT v_id, true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.send_job_invite(text, text, text, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.send_job_invite(text, text, text, integer) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
CREATE OR REPLACE FUNCTION public.send_job_invite(p_employer_id text, p_job_id text, p_worker_id text, p_daily_limit integer DEFAULT 20)
RETURNS TABLE (invite_id uuid, created boolean)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_score integer;
  v_day_start timestamptz;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('job_invite:' || p_employer_id, 0));

  SELECT ji.id INTO v_id FROM public.job_invites ji WHERE ji.job_id = p_job_id AND ji.worker_id = p_worker_id;
  IF FOUND THEN
    RETURN QUERY SELECT v_id, false;
    RETURN;
  END IF;

  SELECT m.score INTO v_score
    FROM public.jobs j
    JOIN public.worker_profiles w ON w.user_id = p_worker_id AND w.deleted_at IS NULL AND w.verification_status <> 'rejected'
    JOIN public.users u ON u.id = w.user_id AND u.role = 'worker' AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL
   CROSS JOIN LATERAL public.match_score(j, w) m
   WHERE j.id = p_job_id AND j.employer_id = p_employer_id AND j.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = p_job_id AND j.status = 'open') THEN RAISE EXCEPTION 'JOB_NOT_OPEN'; END IF;
  IF EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = p_job_id AND a.worker_id = p_worker_id AND a.status <> 'withdrawn') THEN
    RAISE EXCEPTION 'ALREADY_APPLIED';
  END IF;

  v_day_start := pg_catalog.date_trunc('day', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  IF (SELECT pg_catalog.count(*) FROM public.job_invites ji WHERE ji.employer_id = p_employer_id AND ji.created_at >= v_day_start) >= p_daily_limit THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  INSERT INTO public.job_invites (job_id, worker_id, employer_id, score) VALUES (p_job_id, p_worker_id, p_employer_id, v_score)
  RETURNING id INTO v_id;
  RETURN QUERY SELECT v_id, true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.send_job_invite(text, text, text, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.send_job_invite(text, text, text, integer) TO localjobs_app;
  END IF;
END $$;
