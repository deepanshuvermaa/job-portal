-- Money: apply_payment, spend/refund/grant, and the ledger invariant.
-- Runs as the app role, inside a transaction that is rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES
  ('emp-a', '+910000000101', 'employer'),
  ('emp-b', '+910000000102', 'employer'),
  ('emp-c', '+910000000103', 'employer');

INSERT INTO public.credit_transactions (employer_id, amount, credits, razorpay_order_id, status, plan) VALUES
  ('emp-a',  499, 10, 'order_pack',             'pending', NULL),
  ('emp-a',  199,  3, 'order_failed_then_paid', 'failed',  NULL),
  ('emp-a', 1999, 30, 'order_plan',             'pending', 'growth'),
  ('emp-b',  999, 20, 'order_b',                'pending', NULL);

-- emp-a already has an active free plan; the paid plan waits for its payment.
INSERT INTO public.subscriptions (employer_id, plan, credits_per_month, max_active_jobs, price, status, razorpay_order_id) VALUES
  ('emp-a', 'starter',  5,  2,    0, 'active',  NULL),
  ('emp-a', 'growth',  30, 10, 1999, 'pending', 'order_plan');

DO $$
BEGIN
  -- A pack payment is credited exactly once, whoever calls first (verify or webhook).
  ASSERT public.apply_payment('order_pack', 'pay_1', 'emp-a') = 10;
  ASSERT public.apply_payment('order_pack', 'pay_1', 'emp-a') = 0, 'repeat call credited again';
  ASSERT public.apply_payment('order_pack', 'pay_1') = 0, 'webhook-style repeat credited again';
  ASSERT pg_temp.balance('emp-a') = 10;
  ASSERT (SELECT status FROM public.credit_transactions WHERE razorpay_order_id = 'order_pack') = 'completed';
  ASSERT (SELECT razorpay_payment_id FROM public.credit_transactions WHERE razorpay_order_id = 'order_pack') = 'pay_1';
  ASSERT (SELECT count(*) FROM public.credit_ledger WHERE reason = 'payment' AND ref_id = 'order_pack') = 1;

  -- A12: a failed attempt followed by a captured retry on the same order still pays out, once.
  ASSERT public.apply_payment('order_failed_then_paid', 'pay_2', 'emp-a') = 3;
  ASSERT public.apply_payment('order_failed_then_paid', 'pay_2', 'emp-a') = 0;
  ASSERT pg_temp.balance('emp-a') = 13;

  -- A6: every invalid call raises PAYMENT_INVALID and changes nothing.
  PERFORM pg_temp.expect_error($q$SELECT public.apply_payment('order_b', 'pay_3', 'emp-a')$q$, 'P0001', 'PAYMENT_INVALID');
  ASSERT (SELECT status FROM public.credit_transactions WHERE razorpay_order_id = 'order_b') = 'pending',
    'employer mismatch changed the order';
  PERFORM pg_temp.expect_error($q$SELECT public.apply_payment('order_pack', 'pay_1', 'emp-b')$q$, 'P0001', 'PAYMENT_INVALID');
  PERFORM pg_temp.expect_error($q$SELECT public.apply_payment('order_missing', 'pay_9', NULL)$q$, 'P0001', 'PAYMENT_INVALID');
  -- pay_1 already belongs to order_pack.
  PERFORM pg_temp.expect_error($q$SELECT public.apply_payment('order_b', 'pay_1', 'emp-b')$q$, 'P0001', 'PAYMENT_INVALID');
  ASSERT pg_temp.balance('emp-b') IS NULL, 'a rejected payment created a balance';
  ASSERT (SELECT status FROM public.credit_transactions WHERE razorpay_order_id = 'order_b') = 'pending';

  -- A2: a plan payment activates exactly one subscription and credits once.
  ASSERT public.apply_payment('order_plan', 'pay_4', 'emp-a') = 30;
  ASSERT public.apply_payment('order_plan', 'pay_4', 'emp-a') = 0;
  ASSERT pg_temp.balance('emp-a') = 43;
  ASSERT (SELECT count(*) FROM public.subscriptions WHERE employer_id = 'emp-a' AND status = 'active') = 1;
  ASSERT (SELECT status FROM public.subscriptions WHERE razorpay_order_id = 'order_plan') = 'active';
  ASSERT (SELECT expires_at - started_at FROM public.subscriptions WHERE razorpay_order_id = 'order_plan') = interval '30 days';
  ASSERT (SELECT status FROM public.subscriptions WHERE employer_id = 'emp-a' AND plan = 'starter') = 'expired';

  -- A5: spend and refund are idempotent per (reason, ref_id).
  ASSERT public.spend_credit('emp-a', 'interview_spend', 'iv-1') = 42;
  ASSERT public.spend_credit('emp-a', 'interview_spend', 'iv-1') = 42, 'duplicate spend decremented twice';
  ASSERT (SELECT credits_used FROM public.credits WHERE employer_id = 'emp-a') = 1;
  ASSERT public.refund_credit('emp-a', 'interview_refund', 'iv-1') = 43;
  ASSERT public.refund_credit('emp-a', 'interview_refund', 'iv-1') = 43, 'duplicate refund added twice';
  ASSERT (SELECT credits_used FROM public.credits WHERE employer_id = 'emp-a') = 0;

  -- A5: grants are idempotent per (reason, ref_id); a new ref_id is a new grant.
  ASSERT public.grant_credits('emp-b', 5, 'free_monthly', 'emp-b:2026-12') = 5;
  ASSERT public.grant_credits('emp-b', 5, 'free_monthly', 'emp-b:2026-12') = 5, 'same grant applied twice';
  ASSERT public.grant_credits('emp-b', 5, 'free_monthly', 'emp-b:2027-01') = 10;
  PERFORM pg_temp.expect_error($q$SELECT public.grant_credits('emp-b', 0, 'admin_grant', 'log-0')$q$, 'P0001', 'VALIDATION_ERROR');
  -- Without a ref_id there is nothing to deduplicate on.
  ASSERT public.grant_credits('emp-b', 1, 'admin_grant', NULL) = 11;
  ASSERT public.grant_credits('emp-b', 1, 'admin_grant', NULL) = 12;

  -- The balance never goes below zero.
  PERFORM pg_temp.expect_error($q$SELECT public.spend_credit('emp-c', 'interview_spend', 'iv-c0')$q$, 'P0001', 'INSUFFICIENT_CREDITS');
  ASSERT public.grant_credits('emp-c', 1, 'admin_grant', 'log-c1') = 1;
  ASSERT public.spend_credit('emp-c', 'interview_spend', 'iv-c1') = 0;
  -- A retried spend at zero is still a no-op, not an error.
  ASSERT public.spend_credit('emp-c', 'interview_spend', 'iv-c1') = 0;
  PERFORM pg_temp.expect_error($q$SELECT public.spend_credit('emp-c', 'interview_spend', 'iv-c2')$q$, 'P0001', 'INSUFFICIENT_CREDITS');
  ASSERT pg_temp.balance('emp-c') = 0;
  ASSERT NOT EXISTS (SELECT 1 FROM public.credit_ledger WHERE ref_id = 'iv-c2'), 'a refused spend left a ledger row';
  -- Even a direct write cannot make it negative.
  PERFORM pg_temp.expect_error($q$UPDATE public.credits SET credits_remaining = -1 WHERE employer_id = 'emp-c'$q$, '23514');
END $$;

-- The ledger adds up to the balance for every employer. (A balance row whose user
-- no longer exists can come over from the old database; it has no ledger by
-- design and is reported by db/ops/verify_migration.sh instead.)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT c.employer_id, c.credits_remaining FROM public.credits c
            WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = c.employer_id) LOOP
    ASSERT pg_temp.ledger_sum(r.employer_id) = r.credits_remaining,
      format('ledger %s <> balance %s for %s', pg_temp.ledger_sum(r.employer_id), r.credits_remaining, r.employer_id);
  END LOOP;
END $$;

-- The app cannot rewrite history.
SELECT pg_temp.expect_error($q$UPDATE public.credit_ledger SET delta = 100$q$, '42501');
SELECT pg_temp.expect_error($q$DELETE FROM public.credit_ledger$q$, '42501');

ROLLBACK;
