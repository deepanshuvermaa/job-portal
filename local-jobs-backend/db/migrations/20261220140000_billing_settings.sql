-- migrate:up
-- Admin-controlled monetisation (CONTRACTS A26). One row says whether employers pay; the SQL gates read it,
-- so no client can bypass free mode. The launch state is free; the worker switch is stored but gates nothing yet.
CREATE TABLE IF NOT EXISTS public.billing_settings (
  id                        smallint    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  employer_payments_enabled boolean     NOT NULL DEFAULT false,
  worker_payments_enabled   boolean     NOT NULL DEFAULT false,
  free_active_job_limit     integer     NOT NULL DEFAULT 10 CHECK (free_active_job_limit BETWEEN 1 AND 100),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  updated_by                text        REFERENCES public.users(id) ON DELETE SET NULL
);
INSERT INTO public.billing_settings (id) VALUES (1) ON CONFLICT DO NOTHING;

-- A contact opened while employers did not pay keeps its access for good; paid = false marks it as not ledger-backed.
ALTER TABLE public.contact_unlocks ADD COLUMN IF NOT EXISTS paid boolean NOT NULL DEFAULT true;

-- A missing row means "charge": charging is the integrity-safe fallback.
CREATE OR REPLACE FUNCTION public.employer_payments_enabled()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce((SELECT bs.employer_payments_enabled FROM public.billing_settings bs WHERE bs.id = 1), true)
$$;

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
                        AND (s.expires_at IS NULL OR s.expires_at > pg_catalog.now())), 0),
           CASE WHEN public.employer_payments_enabled() THEN 0
                ELSE coalesce((SELECT bs.free_active_job_limit FROM public.billing_settings bs WHERE bs.id = 1), 0) END)
$$;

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

REVOKE EXECUTE ON FUNCTION public.employer_payments_enabled() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.job_slot_limit(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.unlock_contact(text, text, text, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.employer_payments_enabled() TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.job_slot_limit(text) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.unlock_contact(text, text, text, integer) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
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
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('contact_unlock:' || p_employer_id, 0));

  SELECT cu.id INTO v_id
    FROM public.contact_unlocks cu
   WHERE cu.employer_id = p_employer_id AND cu.worker_id = p_worker_id;
  IF FOUND THEN
    RETURN QUERY SELECT v_id, true;
    RETURN;
  END IF;

  v_day_start := date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  IF (SELECT count(*) FROM public.contact_unlocks cu
       WHERE cu.employer_id = p_employer_id AND cu.created_at >= v_day_start) >= p_daily_limit THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  PERFORM public.spend_credit(p_employer_id, 'contact_unlock', p_employer_id || ':' || p_worker_id);

  INSERT INTO public.contact_unlocks (employer_id, worker_id, application_id)
  VALUES (p_employer_id, p_worker_id, p_application_id)
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, false;
END;
$$;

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

DROP FUNCTION IF EXISTS public.employer_payments_enabled();
ALTER TABLE public.contact_unlocks DROP COLUMN IF EXISTS paid;
DROP TABLE IF EXISTS public.billing_settings;
