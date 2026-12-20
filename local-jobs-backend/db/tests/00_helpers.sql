-- Loaded before every test file, in the same psql session (see run.sh).

-- Run `sql` and require it to fail with exactly this SQLSTATE and, when given, this
-- message. Used for both RAISE '<CODE>' contract errors (P0001) and constraint
-- violations (23514, 23505, 23503, 42501).
CREATE OR REPLACE FUNCTION pg_temp.expect_error(p_sql text, p_sqlstate text, p_message text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
  END;

  IF v_state IS NULL THEN
    RAISE EXCEPTION 'expected % % but it succeeded: %', p_sqlstate, coalesce(p_message, ''), p_sql;
  END IF;
  IF v_state <> p_sqlstate OR (p_message IS NOT NULL AND v_message <> p_message) THEN
    RAISE EXCEPTION 'expected % %, got % "%": %', p_sqlstate, coalesce(p_message, ''), v_state, v_message, p_sql;
  END IF;
END $$;

-- The migration ships the free launch state; the checks below exercise the charging behaviour.
-- billing_settings has its own check in 90_billing_settings.sql.
UPDATE public.billing_settings SET employer_payments_enabled = true;

CREATE OR REPLACE FUNCTION pg_temp.balance(p_employer_id text)
RETURNS integer LANGUAGE sql AS $$
  SELECT credits_remaining FROM public.credits WHERE employer_id = p_employer_id;
$$;

CREATE OR REPLACE FUNCTION pg_temp.ledger_sum(p_employer_id text)
RETURNS integer LANGUAGE sql AS $$
  SELECT COALESCE(sum(delta), 0)::integer FROM public.credit_ledger WHERE employer_id = p_employer_id;
$$;
