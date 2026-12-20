-- migrate:up
-- The plan-limit message names the limit ("your plan allows 3 active jobs"), so the limit is a function
-- of its own; assert_job_slot() and the API read the same rule instead of two copies of it.

CREATE OR REPLACE FUNCTION public.job_slot_limit(p_employer_id text)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT greatest(
           CASE WHEN EXISTS (SELECT 1 FROM public.employer_profiles ep
                              WHERE ep.user_id = p_employer_id AND ep.verification_status = 'approved') THEN 3 ELSE 1 END,
           coalesce((SELECT max(s.max_active_jobs) FROM public.subscriptions s
                      WHERE s.employer_id = p_employer_id AND s.status = 'active'
                        AND (s.expires_at IS NULL OR s.expires_at > pg_catalog.now())), 0))
$$;

CREATE OR REPLACE FUNCTION public.assert_job_slot(p_employer_id text)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.users WHERE id = p_employer_id FOR UPDATE;
  IF (SELECT count(*) FROM public.jobs
       WHERE employer_id = p_employer_id AND status IN ('open', 'draft') AND deleted_at IS NULL) >= public.job_slot_limit(p_employer_id) THEN
    RAISE EXCEPTION 'PLAN_LIMIT';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.job_slot_limit(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.job_slot_limit(text) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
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
DROP FUNCTION IF EXISTS public.job_slot_limit(text);
