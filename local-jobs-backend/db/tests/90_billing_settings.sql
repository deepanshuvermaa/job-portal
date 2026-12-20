-- Lane P: billing_settings, free-mode unlock_contact and job_slot_limit. Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.billing_settings) = 1, 'singleton row missing';
  PERFORM pg_temp.expect_error($q$INSERT INTO public.billing_settings (id) VALUES (2)$q$, '23514');
  PERFORM pg_temp.expect_error($q$UPDATE public.billing_settings SET free_active_job_limit = 0$q$, '23514');
  PERFORM pg_temp.expect_error($q$UPDATE public.billing_settings SET free_active_job_limit = 101$q$, '23514');
END $$;

INSERT INTO public.users (id, phone, role) VALUES
  ('bs-emp',  '+910000000901', 'employer'),
  ('bs-w1',   '+910000000902', 'worker'),
  ('bs-w2',   '+910000000903', 'worker');

DO $$
DECLARE
  r record;
BEGIN
  -- Paid mode (the helpers switch it on): a credit is spent, the unlock is paid.
  ASSERT public.employer_payments_enabled();
  PERFORM public.grant_credits('bs-emp', 1, 'seed', 'bs-seed');
  SELECT * INTO r FROM public.unlock_contact('bs-emp', 'bs-w1', NULL);
  ASSERT pg_temp.balance('bs-emp') = 0;
  ASSERT (SELECT paid FROM public.contact_unlocks WHERE worker_id = 'bs-w1');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.unlock_contact('bs-emp', 'bs-w2', NULL)$q$, 'P0001', 'INSUFFICIENT_CREDITS');

  -- Free mode: no credit, no ledger row, paid = false, and the daily cap still holds.
  UPDATE public.billing_settings SET employer_payments_enabled = false, free_active_job_limit = 7;
  ASSERT NOT public.employer_payments_enabled();

  -- RV-02: a worker who applied (any status but withdrawn) is a linked unlock, open to an unverified employer.
  INSERT INTO public.users (id, phone, role) VALUES
    ('bs-w4', '+910000000905', 'worker'),
    ('bs-w5', '+910000000906', 'worker');
  INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, status)
  VALUES ('bs-job', 'bs-emp', 'Cook', 'Day shift', 'cook', 'full-time', 'Sector 5', 'Jaipur', 'open');
  INSERT INTO public.applications (id, job_id, worker_id, status) VALUES
    ('bs-app4', 'bs-job', 'bs-w4', 'rejected'),
    ('bs-app5', 'bs-job', 'bs-w5', 'withdrawn');
  SELECT * INTO r FROM public.unlock_contact('bs-emp', 'bs-w4', NULL);
  ASSERT r.already = false;
  ASSERT (SELECT application_id = 'bs-app4' AND NOT paid FROM public.contact_unlocks WHERE worker_id = 'bs-w4'), 'the link is recorded';

  -- Unlinked (never applied, or withdrawn) needs the employer's own approval.
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.unlock_contact('bs-emp', 'bs-w2', NULL)$q$, 'P0001', 'VERIFICATION_REQUIRED');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.unlock_contact('bs-emp', 'bs-w5', 'bs-app5')$q$, 'P0001', 'VERIFICATION_REQUIRED');
  INSERT INTO public.employer_profiles (user_id, business_name, verification_status) VALUES ('bs-emp', 'Bs Shop', 'approved');

  SELECT * INTO r FROM public.unlock_contact('bs-emp', 'bs-w2', NULL);
  ASSERT r.already = false;
  ASSERT pg_temp.balance('bs-emp') = 0;
  ASSERT (SELECT count(*) FROM public.credit_ledger WHERE reason = 'contact_unlock' AND employer_id = 'bs-emp') = 1;
  ASSERT (SELECT NOT paid AND credits_spent = 0 FROM public.contact_unlocks WHERE worker_id = 'bs-w2');
  INSERT INTO public.users (id, phone, role) VALUES ('bs-w3', '+910000000904', 'worker');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.unlock_contact('bs-emp', 'bs-w3', NULL, 2)$q$, 'P0001', 'RATE_LIMITED');
  -- The unlinked cap counts only unlinked free unlocks (bs-w2 so far), not the linked one or the paid one.
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.unlock_contact('bs-emp', 'bs-w3', NULL, 50, 1)$q$, 'P0001', 'RATE_LIMITED');
  ASSERT (SELECT already FROM public.unlock_contact('bs-emp', 'bs-w3', NULL, 50, 2)) = false;

  -- The free limit lifts the slot limit, never lowers it.
  ASSERT public.job_slot_limit('bs-emp') = 7;
  -- bs-emp is verified from here on (the unlinked unlock above), which already gives 3 slots.
  UPDATE public.billing_settings SET free_active_job_limit = 1;
  ASSERT public.job_slot_limit('bs-emp') = 3;
  UPDATE public.billing_settings SET employer_payments_enabled = true;
  ASSERT public.job_slot_limit('bs-emp') = 3;

  -- Switching on keeps a free unlock; a repeat is free.
  ASSERT (SELECT already FROM public.unlock_contact('bs-emp', 'bs-w2', NULL));

  -- A missing row charges.
  DELETE FROM public.billing_settings;
  ASSERT public.employer_payments_enabled();
END $$;

ROLLBACK;
