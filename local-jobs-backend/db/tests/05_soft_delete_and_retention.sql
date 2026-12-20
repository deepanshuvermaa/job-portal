-- What survives a hard delete, retention functions, and consent defaults.
-- Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES
  ('emp-d', '+910000000401', 'employer'),
  ('w-d',   '+910000000402', 'worker'),
  ('adm',   '+910000000403', 'admin');

INSERT INTO public.reports (id, reporter_id, reported_user_id, reason, description, status, resolved_by)
VALUES ('rep-d', 'w-d', 'emp-d', 'fraud', 'asked for a fee', 'resolved', 'adm');
INSERT INTO public.admin_logs (id, admin_id, action, target_user_id, target_type, target_id)
VALUES ('log-d', 'adm', 'user.ban', 'emp-d', 'user', 'emp-d');
INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, status)
VALUES ('job-d', 'emp-d', 'Cook', 'Day shift', 'cook', 'full-time', 'Sector 5', 'Jaipur', 'open');

INSERT INTO public.otp_verifications (phone, otp_hash, purpose, expires_at, created_at) VALUES
  ('+910000000402', 'h1', 'login', now() - interval '100 days', now() - interval '100 days'),
  ('+910000000402', 'h2', 'login', now() + interval '5 minutes', now());
INSERT INTO public.job_views (job_id, worker_id, viewed_at) VALUES
  ('job-d', 'w-d', now() - interval '200 days'),
  ('job-d', 'w-d', now());

DO $$
BEGIN
  -- Money history blocks a hard delete; the account must be soft-deleted instead.
  PERFORM public.grant_credits('emp-d', 1, 'admin_grant', 'log-d');
  PERFORM pg_temp.expect_error($q$DELETE FROM public.users WHERE id = 'emp-d'$q$, '23503');

  UPDATE public.users SET deleted_at = now() WHERE id = 'emp-d';
  UPDATE public.jobs SET deleted_at = now() WHERE employer_id = 'emp-d';
  ASSERT (SELECT deleted_at IS NOT NULL FROM public.users WHERE id = 'emp-d');

  -- A report outlives the reporter; the admin trail outlives the admin.
  DELETE FROM public.users WHERE id = 'w-d';
  ASSERT (SELECT reporter_id IS NULL FROM public.reports WHERE id = 'rep-d'), 'report lost or reporter kept';
  DELETE FROM public.users WHERE id = 'adm';
  ASSERT (SELECT admin_id IS NULL AND target_id = 'emp-d' FROM public.admin_logs WHERE id = 'log-d'), 'admin log lost';
  ASSERT (SELECT resolved_by IS NULL FROM public.reports WHERE id = 'rep-d');

  -- Retention removes only rows older than the window. (Counts are scoped to this
  -- test's rows so the test also runs on a database that already holds data.)
  ASSERT public.purge_old_otps(30) >= 1;
  ASSERT (SELECT array_agg(otp_hash::text) FROM public.otp_verifications WHERE phone = '+910000000402') = ARRAY['h2'];
  ASSERT public.purge_old_job_views(90) >= 1;
  ASSERT (SELECT count(*) FROM public.job_views WHERE job_id = 'job-d') = 1;
  PERFORM pg_temp.expect_error($q$SELECT public.purge_old_otps(0)$q$, 'P0001', 'VALIDATION_ERROR');
  PERFORM pg_temp.expect_error($q$SELECT public.purge_old_job_views(NULL)$q$, 'P0001', 'VALIDATION_ERROR');

  -- A11: no consent is assumed.
  INSERT INTO public.users (id, phone, role) VALUES ('w-new', '+910000000404', 'worker');
  ASSERT (SELECT whatsapp_opt_in = false AND terms_accepted_at IS NULL FROM public.users WHERE id = 'w-new');
END $$;

-- The admin trail is append-only for the app.
SELECT pg_temp.expect_error($q$UPDATE public.admin_logs SET action = 'nothing'$q$, '42501');
SELECT pg_temp.expect_error($q$DELETE FROM public.admin_logs$q$, '42501');

ROLLBACK;
