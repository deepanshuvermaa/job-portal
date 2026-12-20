-- apply_to_job and increment_job_views. Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES
  ('emp-j', '+910000000201', 'employer'),
  ('w-1',   '+910000000202', 'worker'),
  ('w-2',   '+910000000203', 'worker');

INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, status, deleted_at) VALUES
  ('job-open',    'emp-j', 'Cook',      'Day shift',   'cook',     'full-time', 'Sector 5',  'Jaipur', 'open',   NULL),
  ('job-open-2',  'emp-j', 'Helper',    'Warehouse',   'helper',   'full-time', 'MI Road',   'Jaipur', 'open',   NULL),
  ('job-open-3',  'emp-j', 'Driver',    'Deliveries',  'driver',   'full-time', 'Malviya',   'Jaipur', 'open',   NULL),
  ('job-closed',  'emp-j', 'Cleaner',   'Office',      'cleaner',  'part-time', 'C Scheme',  'Jaipur', 'closed', NULL),
  ('job-draft',   'emp-j', 'Guard',     'Night',       'security', 'full-time', 'Vaishali',  'Jaipur', 'draft',  NULL),
  ('job-deleted', 'emp-j', 'Waiter',    'Restaurant',  'waiter',   'full-time', 'Bapu Bazar','Jaipur', 'open',   now());

DO $$
DECLARE
  v_id text;
BEGIN
  v_id := public.apply_to_job('job-open', 'w-1', 'I have 3 years of experience', 15000, 2);
  ASSERT v_id IS NOT NULL;
  ASSERT (SELECT status FROM public.applications WHERE id = v_id) = 'pending';
  ASSERT (SELECT applications_count FROM public.jobs WHERE id = 'job-open') = 1, 'applications_count trigger did not fire';
  ASSERT (SELECT application_count FROM public.application_limits WHERE worker_id = 'w-1') = 1;

  -- A refused application does not use up the daily allowance.
  PERFORM pg_temp.expect_error($q$SELECT public.apply_to_job('job-open', 'w-1', NULL, NULL, 2)$q$, 'P0001', 'ALREADY_APPLIED');
  PERFORM pg_temp.expect_error($q$SELECT public.apply_to_job('job-closed', 'w-1', NULL, NULL, 2)$q$, 'P0001', 'JOB_NOT_OPEN');
  PERFORM pg_temp.expect_error($q$SELECT public.apply_to_job('job-draft', 'w-1', NULL, NULL, 2)$q$, 'P0001', 'JOB_NOT_OPEN');
  PERFORM pg_temp.expect_error($q$SELECT public.apply_to_job('job-missing', 'w-1', NULL, NULL, 2)$q$, 'P0001', 'NOT_FOUND');
  PERFORM pg_temp.expect_error($q$SELECT public.apply_to_job('job-deleted', 'w-1', NULL, NULL, 2)$q$, 'P0001', 'NOT_FOUND');
  ASSERT (SELECT application_count FROM public.application_limits WHERE worker_id = 'w-1') = 1;

  -- The limit is per worker per day.
  PERFORM public.apply_to_job('job-open-2', 'w-1', NULL, NULL, 2);
  PERFORM pg_temp.expect_error($q$SELECT public.apply_to_job('job-open-3', 'w-1', NULL, NULL, 2)$q$, 'P0001', 'DAILY_LIMIT_REACHED');
  ASSERT (SELECT application_count FROM public.application_limits WHERE worker_id = 'w-1') = 2;
  ASSERT NOT EXISTS (SELECT 1 FROM public.applications WHERE job_id = 'job-open-3' AND worker_id = 'w-1');

  PERFORM public.apply_to_job('job-open-3', 'w-2', NULL, NULL, 2);
  PERFORM pg_temp.expect_error($q$SELECT public.apply_to_job('job-open', 'w-2', NULL, NULL, 0)$q$, 'P0001', 'DAILY_LIMIT_REACHED');

  PERFORM public.increment_job_views('job-open');
  PERFORM public.increment_job_views('job-open');
  ASSERT (SELECT views_count FROM public.jobs WHERE id = 'job-open') = 2;
END $$;

ROLLBACK;
