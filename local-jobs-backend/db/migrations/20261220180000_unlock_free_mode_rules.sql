-- migrate:up
-- While employers do not pay, a contact is no longer open to anyone who asks (RV-02). The credit used to be what made
-- collecting phone numbers costly; with it gone the rules below stand in for it, inside unlock_contact so that no path
-- (unlock, interview booking) can bypass them:
--   linked   - the worker applied to one of this employer's jobs, in any status except withdrawn: allowed, under the
--              existing daily cap (p_daily_limit);
--   unlinked - needs the employer's own verification_status = 'approved' (else VERIFICATION_REQUIRED) and at most
--              p_unlinked_daily_limit such unlocks per IST day (else RATE_LIMITED). LIMITS.UNLOCKS_UNLINKED_PER_DAY in
--              domain/constants.ts passes the same number; 10 here is only the documented default.
-- Paid mode is unchanged. Pairs already unlocked keep their access (the early return below), as CONTRACTS A21 says.
-- The old 4-argument signature is dropped so that calls with fewer arguments stay unambiguous.
DROP FUNCTION IF EXISTS public.unlock_contact(text, text, text, integer);

CREATE OR REPLACE FUNCTION public.unlock_contact(
  p_employer_id text,
  p_worker_id text,
  p_application_id text DEFAULT NULL,
  p_daily_limit integer DEFAULT 50,
  p_unlinked_daily_limit integer DEFAULT 10
)
RETURNS TABLE (unlock_id uuid, already boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_day_start timestamptz;
  v_paid boolean := public.employer_payments_enabled();
  v_link text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('contact_unlock:' || p_employer_id, 0));

  SELECT cu.id INTO v_id
    FROM public.contact_unlocks cu
   WHERE cu.employer_id = p_employer_id AND cu.worker_id = p_worker_id;
  IF FOUND THEN
    RETURN QUERY SELECT v_id, true;
    RETURN;
  END IF;

  -- The daily cap is an abuse guard, so it applies in free mode too.
  v_day_start := date_trunc('day', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  IF (SELECT count(*) FROM public.contact_unlocks cu
       WHERE cu.employer_id = p_employer_id AND cu.created_at >= v_day_start) >= p_daily_limit THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  IF NOT v_paid THEN
    SELECT a.id INTO v_link
      FROM public.applications a
      JOIN public.jobs j ON j.id = a.job_id
     WHERE a.worker_id = p_worker_id AND j.employer_id = p_employer_id AND a.status <> 'withdrawn'
     ORDER BY coalesce(a.id = p_application_id, false) DESC, a.applied_at DESC
     LIMIT 1;
    IF v_link IS NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.employer_profiles ep
                      WHERE ep.user_id = p_employer_id AND ep.verification_status = 'approved') THEN
        RAISE EXCEPTION 'VERIFICATION_REQUIRED';
      END IF;
      IF (SELECT count(*) FROM public.contact_unlocks cu
           WHERE cu.employer_id = p_employer_id AND cu.created_at >= v_day_start
             AND cu.application_id IS NULL AND NOT cu.paid) >= p_unlinked_daily_limit THEN
        RAISE EXCEPTION 'RATE_LIMITED';
      END IF;
    END IF;
  ELSE
    PERFORM public.spend_credit(p_employer_id, 'contact_unlock', p_employer_id || ':' || p_worker_id);
  END IF;

  INSERT INTO public.contact_unlocks (employer_id, worker_id, application_id, credits_spent, paid)
  VALUES (p_employer_id, p_worker_id, coalesce(p_application_id, v_link), CASE WHEN v_paid THEN 1 ELSE 0 END, v_paid)
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, false;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.unlock_contact(text, text, text, integer, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.unlock_contact(text, text, text, integer, integer) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
DROP FUNCTION IF EXISTS public.unlock_contact(text, text, text, integer, integer);

CREATE OR REPLACE FUNCTION public.unlock_contact(
  p_employer_id text,
  p_worker_id text,
  p_application_id text DEFAULT NULL,
  p_daily_limit integer DEFAULT 50
)
RETURNS TABLE (unlock_id uuid, already boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_day_start timestamptz;
  v_paid boolean := public.employer_payments_enabled();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('contact_unlock:' || p_employer_id, 0));

  SELECT cu.id INTO v_id
    FROM public.contact_unlocks cu
   WHERE cu.employer_id = p_employer_id AND cu.worker_id = p_worker_id;
  IF FOUND THEN
    RETURN QUERY SELECT v_id, true;
    RETURN;
  END IF;

  -- The daily cap is an abuse guard, so it applies in free mode too.
  v_day_start := date_trunc('day', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  IF (SELECT count(*) FROM public.contact_unlocks cu
       WHERE cu.employer_id = p_employer_id AND cu.created_at >= v_day_start) >= p_daily_limit THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  IF v_paid THEN
    PERFORM public.spend_credit(p_employer_id, 'contact_unlock', p_employer_id || ':' || p_worker_id);
  END IF;

  INSERT INTO public.contact_unlocks (employer_id, worker_id, application_id, credits_spent, paid)
  VALUES (p_employer_id, p_worker_id, p_application_id, CASE WHEN v_paid THEN 1 ELSE 0 END, v_paid)
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, false;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.unlock_contact(text, text, text, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.unlock_contact(text, text, text, integer) TO localjobs_app;
  END IF;
END $$;
