-- W2-B: unlock_contact, issue_invoice and their constraints. Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES
  ('emp-u', '+910000000401', 'employer'),
  ('w-u1',  '+910000000402', 'worker'),
  ('w-u2',  '+910000000403', 'worker');
INSERT INTO public.credit_transactions (id, employer_id, amount, credits, razorpay_order_id, status) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'emp-u', 399, 15, 'order_u1', 'completed'),
  ('00000000-0000-4000-8000-0000000000a2', 'emp-u', 149,  5, 'order_u2', 'completed');

DO $$
DECLARE
  r record;
  v_first uuid;
BEGIN
  PERFORM public.grant_credits('emp-u', 2, 'seed', 'u-seed');

  -- First call spends, second is free and returns the same row.
  SELECT * INTO r FROM public.unlock_contact('emp-u', 'w-u1', NULL);
  ASSERT r.already = false;
  v_first := r.unlock_id;
  ASSERT pg_temp.balance('emp-u') = 1;
  SELECT * INTO r FROM public.unlock_contact('emp-u', 'w-u1', NULL);
  ASSERT r.already = true AND r.unlock_id = v_first;
  ASSERT pg_temp.balance('emp-u') = 1, 'a repeat unlock spent a credit';
  ASSERT (SELECT ref_id FROM public.credit_ledger WHERE reason = 'contact_unlock') = 'emp-u:w-u1';
  ASSERT pg_temp.ledger_sum('emp-u') = pg_temp.balance('emp-u'), 'ledger no longer adds up';

  -- The last credit goes, then the balance refuses.
  PERFORM public.unlock_contact('emp-u', 'w-u2', NULL);
END $$;

-- Daily limit: a limit of 2 refuses a third distinct worker, but not a repeat of one already unlocked.
INSERT INTO public.users (id, phone, role) VALUES ('w-u3', '+910000000404', 'worker');
SELECT public.grant_credits('emp-u', 5, 'seed', 'u-seed-2');
DO $$
BEGIN
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.unlock_contact('emp-u', 'w-u3', NULL, 2)$q$, 'P0001', 'RATE_LIMITED');
  ASSERT (SELECT already FROM public.unlock_contact('emp-u', 'w-u1', NULL, 2)) = true;
END $$;
INSERT INTO public.users (id, phone, role) VALUES ('emp-poor', '+910000000405', 'employer');
DO $$
BEGIN
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.unlock_contact('emp-poor', 'w-u1', NULL)$q$, 'P0001', 'INSUFFICIENT_CREDITS');
  ASSERT NOT EXISTS (SELECT 1 FROM public.contact_unlocks WHERE employer_id = 'emp-poor');
END $$;

-- Invoices: sequential per financial year, exact sums, one per transaction.
DO $$
DECLARE
  a uuid;
  b uuid;
BEGIN
  a := public.issue_invoice('00000000-0000-4000-8000-0000000000a1', 33814, 3043, 3043, 0, 'Maharashtra', NULL, 'Shop', '2027-03-31T18:29:00Z');
  b := public.issue_invoice('00000000-0000-4000-8000-0000000000a2', 12627, 0, 0, 2273, 'Gujarat', NULL, 'Shop', '2027-03-31T18:31:00Z');
  ASSERT (SELECT invoice_no FROM public.invoices WHERE id = a) = 'LJ/2026-27/000001';
  ASSERT (SELECT invoice_no FROM public.invoices WHERE id = b) = 'LJ/2027-28/000001', 'a new financial year did not restart';
  ASSERT public.issue_invoice('00000000-0000-4000-8000-0000000000a1', 1, 0, 0, 0, NULL, NULL, 'x') = a, 'repeat issued a second invoice';
  ASSERT (SELECT total_paise FROM public.invoices WHERE id = a) = 39900;
  PERFORM pg_temp.expect_error($q$UPDATE public.invoices SET total_paise = total_paise + 1$q$, '23514');
  PERFORM pg_temp.expect_error($q$UPDATE public.invoices SET cgst_paise = 5, taxable_paise = taxable_paise - 5 WHERE igst_paise > 0$q$, '23514');
  PERFORM pg_temp.expect_error($q$SELECT public.issue_invoice(gen_random_uuid(), 1, 0, 0, 0, NULL, NULL, 'x')$q$, 'P0001', 'NOT_FOUND');
END $$;

ROLLBACK;
