-- User 360 controls (CONTRACTS A30): posting pause in employer_in_good_standing, revoked unlocks, admin notes. Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES
  ('uc-emp', '+910000000951', 'employer'),
  ('uc-w1',  '+910000000952', 'worker'),
  ('uc-w2',  '+910000000953', 'worker'),
  ('uc-adm', '+910000000954', 'admin');
INSERT INTO public.employer_profiles (user_id, business_name, verification_status) VALUES ('uc-emp', 'Shop', 'approved');

DO $$
BEGIN
  -- Standing: a pause hides the employer exactly like a rejection does, and clearing it brings them back.
  ASSERT public.employer_in_good_standing('uc-emp');
  UPDATE public.employer_profiles SET posting_suspended_at = now() WHERE user_id = 'uc-emp';
  ASSERT NOT public.employer_in_good_standing('uc-emp'), 'a suspended employer is not in good standing';
  UPDATE public.employer_profiles SET posting_suspended_at = NULL WHERE user_id = 'uc-emp';
  ASSERT public.employer_in_good_standing('uc-emp');

  -- A revoked pair cannot be unlocked again, and costs nothing to ask.
  PERFORM public.grant_credits('uc-emp', 3, 'seed', 'uc-seed');
  PERFORM public.unlock_contact('uc-emp', 'uc-w1', NULL);
  ASSERT pg_temp.balance('uc-emp') = 2;
  UPDATE public.contact_unlocks SET revoked_at = now(), revoked_by = 'uc-adm' WHERE worker_id = 'uc-w1';
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.unlock_contact('uc-emp', 'uc-w1', NULL)$q$, 'P0001', 'CONTACT_REVOKED');
  ASSERT pg_temp.balance('uc-emp') = 2;
  -- Another worker is unaffected.
  ASSERT (SELECT already FROM public.unlock_contact('uc-emp', 'uc-w2', NULL)) = false;
  -- Reinstating answers "already" again.
  UPDATE public.contact_unlocks SET revoked_at = NULL, revoked_by = NULL WHERE worker_id = 'uc-w1';
  ASSERT (SELECT already FROM public.unlock_contact('uc-emp', 'uc-w1', NULL));

  -- The refund goes through the ledger once per unlock.
  PERFORM public.refund_credit('uc-emp', 'admin_refund', (SELECT id::text FROM public.contact_unlocks WHERE worker_id = 'uc-w1'));
  PERFORM public.refund_credit('uc-emp', 'admin_refund', (SELECT id::text FROM public.contact_unlocks WHERE worker_id = 'uc-w1'));
  ASSERT pg_temp.balance('uc-emp') = 2, 'the second refund with the same ref is a no-op';

  -- Notes: some text, bounded, and gone with the user row's cascade.
  INSERT INTO public.admin_user_notes (user_id, admin_id, note) VALUES ('uc-w1', 'uc-adm', 'Called twice');
  PERFORM pg_temp.expect_error($q$INSERT INTO public.admin_user_notes (user_id, admin_id, note) VALUES ('uc-w1', 'uc-adm', '   ')$q$, '23514');
END $$;

ROLLBACK;
