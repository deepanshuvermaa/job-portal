-- Wave 4, L2: jobs_default_expiry and apply_to_job (20261221110200), background_tasks (20261221110000) and the instant
-- alert index (20261221110100). Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES
  ('l2-emp', '+910000006001', 'employer'),
  ('l2-w',   '+910000006002', 'worker');

INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, status, expiry_date) VALUES
  ('l2-new',     'l2-emp', 'Cook',   'd', 'cook',   'full-time', 'x', 'Jaipur', 'open',   NULL),
  ('l2-kept',    'l2-emp', 'Helper', 'd', 'helper', 'full-time', 'x', 'Jaipur', 'open',   now() + interval '3 days'),
  ('l2-draft',   'l2-emp', 'Guard',  'd', 'guard',  'full-time', 'x', 'Jaipur', 'draft',  NULL),
  ('l2-expired', 'l2-emp', 'Driver', 'd', 'driver', 'full-time', 'x', 'Jaipur', 'closed', now() - interval '2 days');

DO $$
BEGIN
  -- #5: an open job with no expiry gets 30 days; an explicit future one is kept; a draft gets none until it opens.
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-new') = now() + interval '30 days', 'new open job: 30 days';
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-kept') = now() + interval '3 days', 'explicit expiry kept';
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-draft') IS NULL, 'a draft does not expire';
  UPDATE public.jobs SET status = 'open' WHERE id = 'l2-draft';
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-draft') = now() + interval '30 days', 'approval gives 30 days';

  -- Reopening an expired job gives it a fresh lifetime; editing an open one leaves the date alone.
  UPDATE public.jobs SET status = 'open' WHERE id = 'l2-expired';
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-expired') = now() + interval '30 days', 'reopen renews';
  UPDATE public.jobs SET title = 'Helper 2', expiry_date = now() - interval '1 day' WHERE id = 'l2-kept';
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-kept') = now() - interval '1 day', 'only a status change renews';

  -- apply_to_job refuses a job past expiry, and counts the IST day (#6).
  PERFORM pg_temp.expect_error($q$SELECT public.apply_to_job('l2-kept', 'l2-w', NULL, NULL, 5)$q$, 'P0001', 'JOB_NOT_OPEN');
  PERFORM public.apply_to_job('l2-new', 'l2-w', NULL, NULL, 5);
  ASSERT (SELECT application_date FROM public.application_limits WHERE worker_id = 'l2-w') = (now() AT TIME ZONE 'Asia/Kolkata')::date,
    'the daily counter is keyed by the IST date';
  ASSERT position('Asia/Kolkata' in pg_get_functiondef('public.apply_to_job(text,text,text,numeric,integer)'::regprocedure)) > 0
     AND position('''UTC''' in pg_get_functiondef('public.apply_to_job(text,text,text,numeric,integer)'::regprocedure)) = 0,
    'apply_to_job uses the IST day';

  -- background_tasks: dedupe only with a key; outcome columns are exclusive; kind is a plain identifier.
  INSERT INTO public.background_tasks (kind, payload, dedupe_key) VALUES ('job_published', '{"jobId":"l2-new"}', 'k1');
  INSERT INTO public.background_tasks (kind, payload, dedupe_key) VALUES ('job_published', '{"jobId":"l2-new"}', 'k1') ON CONFLICT DO NOTHING;
  INSERT INTO public.background_tasks (kind, payload) VALUES ('job_published', '{"jobId":"l2-new"}'), ('job_published', '{"jobId":"l2-new"}');
  ASSERT (SELECT count(*) FROM public.background_tasks WHERE payload->>'jobId' = 'l2-new') = 3;
  PERFORM pg_temp.expect_error($q$INSERT INTO public.background_tasks (kind, processed_at, failed_at) VALUES ('job_published', now(), now())$q$, '23514', NULL);
  PERFORM pg_temp.expect_error($q$INSERT INTO public.background_tasks (kind) VALUES ('Bad Kind')$q$, '23514', NULL);
END;
$$;

RESET ROLE;

-- The backfill rule (statement copied from the migration): rows that existed before it had no expiry. Legacy rows are
-- inserted with the trigger off, as they were.
ALTER TABLE public.jobs DISABLE TRIGGER jobs_default_expiry;
INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, status, created_at, expiry_date) VALUES
  ('l2-old',    'l2-emp', 'A', 'd', 'cook', 'full-time', 'x', 'Jaipur', 'open',   now() - interval '60 days', NULL),
  ('l2-recent', 'l2-emp', 'B', 'd', 'cook', 'full-time', 'x', 'Jaipur', 'open',   now() - interval '1 day',   NULL),
  ('l2-lapsed', 'l2-emp', 'C', 'd', 'cook', 'full-time', 'x', 'Jaipur', 'open',   now() - interval '40 days', now() - interval '5 days'),
  ('l2-shut',   'l2-emp', 'D', 'd', 'cook', 'full-time', 'x', 'Jaipur', 'closed', now() - interval '60 days', NULL);
ALTER TABLE public.jobs ENABLE TRIGGER jobs_default_expiry;
UPDATE public.jobs
   SET expiry_date = greatest(created_at + interval '30 days', now() + interval '14 days')
 WHERE status = 'open' AND deleted_at IS NULL AND (expiry_date IS NULL OR expiry_date <= now());

DO $$
BEGIN
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-old') = now() + interval '14 days', 'old job: two weeks of notice';
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-recent') = now() - interval '1 day' + interval '30 days', 'recent job: natural expiry';
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-lapsed') = now() + interval '14 days', 'lapsed open job: two weeks';
  ASSERT (SELECT expiry_date FROM public.jobs WHERE id = 'l2-shut') IS NULL, 'closed jobs are left alone';
  ASSERT NOT EXISTS (SELECT 1 FROM public.jobs WHERE status = 'open' AND deleted_at IS NULL AND (expiry_date IS NULL OR expiry_date <= now())),
    'after the backfill no open job is expired or undated';
  ASSERT (SELECT indisvalid FROM pg_index WHERE indexrelid = 'public.idx_job_alert_preferences_instant_active'::regclass), 'instant alert index';
  ASSERT (SELECT indisvalid FROM pg_index WHERE indexrelid = 'public.background_tasks_pending'::regclass), 'pending tasks index';
  ASSERT (SELECT indisvalid FROM pg_index WHERE indexrelid = 'public.idx_jobs_open_expiry'::regclass), 'open jobs by expiry index';
END;
$$;

ROLLBACK;
