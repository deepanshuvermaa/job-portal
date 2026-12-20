-- migrate:up

-- Credit ledger and RPCs: every credit change goes through one of these
-- functions, in one transaction, and leaves a ledger row behind.
--
-- Contract: CONTRACTS.md §1 and §6 (A2, A5, A6, A12). Exact signatures and error
-- codes are listed in db/CONTRACT_NOTES.md §4.
--
-- Shared rules for the functions below:
--   * SECURITY INVOKER: they run with the caller's rights. Only the app role
--     (localjobs_app) may execute them, and it can already write these tables,
--     so nothing is elevated. EXECUTE is revoked from PUBLIC below.
--   * search_path is empty; every object is schema-qualified.
--   * Errors are RAISE EXCEPTION '<CODE>' (SQLSTATE P0001); the message is the
--     code alone so the API can map it to an HTTP status.
--   * Concurrency: the employer's `credits` row is the lock. Every function takes
--     it (FOR UPDATE, or implicitly through UPDATE / INSERT ... ON CONFLICT)
--     before reading the balance or the ledger, so two calls for the same
--     employer run one after the other.

CREATE TABLE IF NOT EXISTS public.credit_ledger (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  employer_id   text        NOT NULL,
  delta         integer     NOT NULL CHECK (delta <> 0),
  balance_after integer     NOT NULL CHECK (balance_after >= 0),
  reason        text        NOT NULL,
  ref_id        text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.credit_ledger IS
  'Append-only history of credit changes. sum(delta) per employer equals credits.credits_remaining.';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'credit_ledger_employer_id_fkey') THEN
    -- RESTRICT: the ledger is an accounting record and outlives the account.
    ALTER TABLE public.credit_ledger
      ADD CONSTRAINT credit_ledger_employer_id_fkey
      FOREIGN KEY (employer_id) REFERENCES public.users(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_credit_ledger_employer_created
  ON public.credit_ledger (employer_id, created_at DESC);

-- A5: one event, one ledger row. Callers retry safely by reusing the ref_id.
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_reason_ref_uidx
  ON public.credit_ledger (reason, ref_id) WHERE ref_id IS NOT NULL;

-- Balances that existed before the ledger get one opening row each, so the
-- "ledger adds up to the balance" invariant holds from day one.
INSERT INTO public.credit_ledger (employer_id, delta, balance_after, reason, ref_id)
SELECT c.employer_id, c.credits_remaining, c.credits_remaining, 'opening_balance', 'opening:' || c.employer_id
  FROM public.credits c
 WHERE c.credits_remaining > 0
   AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = c.employer_id)
   AND NOT EXISTS (SELECT 1 FROM public.credit_ledger l WHERE l.employer_id = c.employer_id)
ON CONFLICT DO NOTHING;


-- Shared body of grant_credits / refund_credit / spend_credit (A5).
-- p_delta changes the balance; p_used_delta changes the credits_used counter
-- (+1 for a spend, -1 for a refund, 0 for a grant). Returns the balance after the
-- call, or the unchanged balance when (reason, ref_id) was already applied.
CREATE OR REPLACE FUNCTION public.change_credits(
  p_employer_id text,
  p_delta integer,
  p_used_delta integer,
  p_reason text,
  p_ref_id text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_balance integer;
BEGIN
  IF p_delta > 0 THEN
    -- Creates the row if missing and locks it either way.
    INSERT INTO public.credits (employer_id, credits_remaining, credits_used)
    VALUES (p_employer_id, 0, 0)
    ON CONFLICT (employer_id) DO NOTHING;
  END IF;

  SELECT credits_remaining INTO v_balance
    FROM public.credits
   WHERE employer_id = p_employer_id
     FOR UPDATE;

  IF p_ref_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.credit_ledger WHERE reason = p_reason AND ref_id = p_ref_id) THEN
    RETURN COALESCE(v_balance, 0);
  END IF;

  IF p_delta < 0 AND COALESCE(v_balance, 0) + p_delta < 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_CREDITS';
  END IF;

  BEGIN
    UPDATE public.credits
       SET credits_remaining = credits_remaining + p_delta,
           credits_used = GREATEST(credits_used + p_used_delta, 0)
     WHERE employer_id = p_employer_id
     RETURNING credits_remaining INTO v_balance;

    INSERT INTO public.credit_ledger (employer_id, delta, balance_after, reason, ref_id)
    VALUES (p_employer_id, p_delta, v_balance, p_reason, p_ref_id);
  EXCEPTION WHEN unique_violation THEN
    -- Same (reason, ref_id) committed by a call for another employer between our
    -- check and our insert. The sub-block rolled our update back; report as a no-op.
    SELECT credits_remaining INTO v_balance FROM public.credits WHERE employer_id = p_employer_id;
  END;

  RETURN v_balance;
END;
$$;

COMMENT ON FUNCTION public.change_credits(text, integer, integer, text, text) IS
  'Internal helper for grant_credits, refund_credit and spend_credit. Not part of the API contract.';

-- §1: spend one credit, or raise INSUFFICIENT_CREDITS. Never goes below zero.
CREATE OR REPLACE FUNCTION public.spend_credit(p_employer_id text, p_reason text, p_ref_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RETURN public.change_credits(p_employer_id, -1, 1, p_reason, p_ref_id);
END;
$$;

-- §1: give one credit back (for example when an interview insert fails).
CREATE OR REPLACE FUNCTION public.refund_credit(p_employer_id text, p_reason text, p_ref_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RETURN public.change_credits(p_employer_id, 1, -1, p_reason, p_ref_id);
END;
$$;

-- §1: free tier, admin grants, subscription renewals.
CREATE OR REPLACE FUNCTION public.grant_credits(p_employer_id text, p_amount integer, p_reason text, p_ref_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR';
  END IF;
  RETURN public.change_credits(p_employer_id, p_amount, 0, p_reason, p_ref_id);
END;
$$;

-- §1 + A2 + A6 + A12: credit a verified Razorpay payment exactly once.
-- Returns the credits added; 0 when the order was already completed.
-- An order may be completed from 'pending' or 'failed': Razorpay can report a
-- failed attempt and then capture a retry on the same order, and the caller has
-- already verified the payment signature before calling this.
CREATE OR REPLACE FUNCTION public.apply_payment(p_order_id text, p_payment_id text, p_employer_id text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_tx public.credit_transactions%ROWTYPE;
  v_balance integer;
BEGIN
  SELECT * INTO v_tx
    FROM public.credit_transactions
   WHERE razorpay_order_id = p_order_id
     FOR UPDATE;

  IF NOT FOUND OR (p_employer_id IS NOT NULL AND v_tx.employer_id IS DISTINCT FROM p_employer_id) THEN
    RAISE EXCEPTION 'PAYMENT_INVALID';
  END IF;

  IF v_tx.status = 'completed' THEN
    RETURN 0;
  END IF;

  BEGIN
    UPDATE public.credit_transactions
       SET status = 'completed',
           razorpay_payment_id = p_payment_id
     WHERE id = v_tx.id;
  EXCEPTION WHEN unique_violation THEN
    -- This payment id is already attached to a different order.
    RAISE EXCEPTION 'PAYMENT_INVALID';
  END;

  -- Lock the employer's balance before touching subscriptions, so two plan
  -- payments for one employer cannot both end up active.
  INSERT INTO public.credits (employer_id, credits_remaining, credits_used)
  VALUES (v_tx.employer_id, 0, 0)
  ON CONFLICT (employer_id) DO NOTHING;

  SELECT credits_remaining INTO v_balance
    FROM public.credits WHERE employer_id = v_tx.employer_id FOR UPDATE;

  IF v_tx.credits > 0 THEN
    UPDATE public.credits
       SET credits_remaining = credits_remaining + v_tx.credits
     WHERE employer_id = v_tx.employer_id
     RETURNING credits_remaining INTO v_balance;

    INSERT INTO public.credit_ledger (employer_id, delta, balance_after, reason, ref_id)
    VALUES (v_tx.employer_id, v_tx.credits, v_balance, 'payment', p_order_id);
  END IF;

  IF v_tx.plan IS NOT NULL THEN
    UPDATE public.subscriptions
       SET status = 'expired'
     WHERE employer_id = v_tx.employer_id
       AND status = 'active'
       AND razorpay_order_id IS DISTINCT FROM p_order_id;

    UPDATE public.subscriptions
       SET status = 'active',
           started_at = now(),
           expires_at = now() + interval '30 days'
     WHERE razorpay_order_id = p_order_id
       AND status = 'pending';
  END IF;

  RETURN GREATEST(v_tx.credits, 0);
END;
$$;

-- §1: apply for a job in one transaction. Checks, in order: the job exists and
-- is open, the worker has not applied, the worker is under today's limit.
-- "Today" is the UTC date, matching application_limits rows written so far.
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

-- §1: atomic view counter (the old code read, added one, and wrote back).
CREATE OR REPLACE FUNCTION public.increment_job_views(p_job_id text)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  UPDATE public.jobs SET views_count = COALESCE(views_count, 0) + 1 WHERE id = p_job_id;
$$;

-- EXECUTE goes to the app role through db/ops/create_app_role.sql, not to everyone.
REVOKE EXECUTE ON FUNCTION public.change_credits(text, integer, integer, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.spend_credit(text, text, text)                     FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.refund_credit(text, text, text)                    FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.grant_credits(text, integer, text, text)           FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.apply_payment(text, text, text)                    FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.apply_to_job(text, text, text, numeric, integer)   FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.increment_job_views(text)                          FROM PUBLIC;

-- migrate:down

-- Dropping the ledger loses credit history; only for local and test databases.
DROP FUNCTION IF EXISTS
  public.increment_job_views(text),
  public.apply_to_job(text, text, text, numeric, integer),
  public.apply_payment(text, text, text),
  public.grant_credits(text, integer, text, text),
  public.refund_credit(text, text, text),
  public.spend_credit(text, text, text),
  public.change_credits(text, integer, integer, text, text);
DROP TABLE IF EXISTS public.credit_ledger;
