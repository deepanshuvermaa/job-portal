-- migrate:up

-- One paid reveal of a worker's phone per employer. The unique pair makes the unlock permanent
-- and idempotent: unlocking again costs nothing.
CREATE TABLE IF NOT EXISTS public.contact_unlocks (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  employer_id    text        NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  worker_id      text        NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  application_id text        REFERENCES public.applications(id) ON DELETE SET NULL,
  credits_spent  integer     NOT NULL DEFAULT 1 CHECK (credits_spent >= 0),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employer_id, worker_id)
);
CREATE INDEX IF NOT EXISTS idx_contact_unlocks_employer_created
  ON public.contact_unlocks (employer_id, created_at DESC);

COMMENT ON TABLE public.connections IS
  'DEPRECATED (Wave 2): connection requests are retired in favour of contact_unlocks. Rows are kept read-only; an approved row still counts as an unlocked contact.';

-- Spends one credit and records the unlock in one transaction.
--   * Idempotent per (employer, worker): a second call returns the same row with already = true
--     and changes nothing, even after the caller ran out of credits.
--   * At most p_daily_limit new unlocks per employer per IST day (RATE_LIMITED).
--   * INSUFFICIENT_CREDITS comes from spend_credit.
-- Who may be unlocked is decided by the service; this function owns the money and the counts.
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
  -- Serialise this employer's unlocks, so the daily count and the credit spend of two
  -- concurrent requests cannot both pass the checks below.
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

REVOKE EXECUTE ON FUNCTION public.unlock_contact(text, text, text, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.unlock_contact(text, text, text, integer) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
DROP FUNCTION IF EXISTS public.unlock_contact(text, text, text, integer);
COMMENT ON TABLE public.connections IS NULL;
DROP TABLE IF EXISTS public.contact_unlocks;
