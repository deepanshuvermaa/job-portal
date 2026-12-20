-- W2-C: geo, matching, hire confirmation, interview refunds and the active-job limit.
-- Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role, is_verified) VALUES
  ('emp-g', '+910000003101', 'employer', true),
  ('w-g1',  '+910000003102', 'worker', true),
  ('w-g2',  '+910000003103', 'worker', true);
INSERT INTO public.employer_profiles (user_id, business_name, verification_status) VALUES ('emp-g', 'Geo Foods', 'approved');
INSERT INTO public.worker_profiles (user_id, full_name, city, state, skills, minimum_salary)
  VALUES ('w-g1', 'Indore Worker', 'Indore', 'Madhya Pradesh', ARRAY['Driving'], 12000);
SELECT public.grant_credits('emp-g', 5, 'seed', 'seed-g');

DO $$
DECLARE
  v_km double precision;
BEGIN
  -- Haversine: Indore to Bhopal is 171 km in a straight line.
  SELECT public.geo_distance_km(a.lat, a.lng, b.lat, b.lng) INTO v_km
    FROM public.cities a, public.cities b WHERE a.name = 'Indore' AND b.name = 'Bhopal';
  ASSERT abs(v_km - 171.4) < 1, format('Indore-Bhopal was %s km', v_km);
  ASSERT public.geo_distance_km(10, 10, 10, 10) = 0;

  -- The trigger gives a worker and a job the coordinates of their city.
  ASSERT (SELECT latitude FROM public.worker_profiles WHERE user_id = 'w-g1') IS NOT NULL, 'worker geo missing';
END $$;

INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, state, status, required_skills, salary_min, salary_max, salary_type, vacancies) VALUES
  ('g-near', 'emp-g', 'Driver',  'd', 'driver', 'full-time', 'Mhow',   'Mhow',   'Madhya Pradesh', 'open',  ARRAY['driving'], 12000, 15000, 'monthly', 1),
  ('g-mid',  'emp-g', 'Driver 2','d', 'driver', 'full-time', 'Dewas',  'Dewas',  'Madhya Pradesh', 'open',  ARRAY['driving'], 12000, 15000, 'monthly', 2),
  ('g-far',  'emp-g', 'Driver 3','d', 'driver', 'full-time', 'Bhopal', 'Bhopal', 'Madhya Pradesh', 'draft', ARRAY['driving'], 12000, 15000, 'monthly', 1);

DO $$
DECLARE
  v_ids text[];
BEGIN
  ASSERT (SELECT latitude FROM public.jobs WHERE id = 'g-near') IS NOT NULL, 'job geo missing';

  -- The seed may add demo jobs; only this test's g-* jobs are asserted on.
  SELECT array_agg(job_id ORDER BY distance_km) INTO v_ids
    FROM public.jobs_near((SELECT lat FROM public.cities WHERE name = 'Indore'), (SELECT lng FROM public.cities WHERE name = 'Indore'), 50) WHERE job_id LIKE 'g-%';
  ASSERT v_ids = ARRAY['g-near', 'g-mid'], format('jobs_near within 50 km returned %s', v_ids);
  ASSERT NOT EXISTS (SELECT 1 FROM public.jobs_near(22.7, 75.8, 20) WHERE job_id = 'g-mid'), 'Dewas is 36 km away';

  -- recommend_jobs ranks and reports distance; both jobs match the skill and pay.
  ASSERT (SELECT count(*) FROM public.recommend_jobs('w-g1', 100, 0) WHERE job_id LIKE 'g-%') = 2;
  ASSERT (SELECT job_id FROM public.recommend_jobs('w-g1', 100, 0) WHERE job_id LIKE 'g-%' ORDER BY score DESC, job_id LIMIT 1) = 'g-near';
  ASSERT (SELECT max(score) FROM public.recommend_jobs('w-g1', 100, 0)) <= 100;
END $$;

-- Hire confirmation: idempotent per side, hired only when both have confirmed, job fills when full.
INSERT INTO public.applications (id, job_id, worker_id, status) VALUES
  ('ga-1', 'g-near', 'w-g1', 'shortlisted'),
  ('ga-2', 'g-near', 'w-g2', 'shortlisted');

DO $$
BEGIN
  ASSERT (SELECT outcome FROM public.confirm_hire('ga-1', 'emp-g')) = 'waiting';
  ASSERT (SELECT newly_confirmed FROM public.confirm_hire('ga-1', 'emp-g')) = false, 'repeat must not be new';
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.confirm_hire('ga-1', 'w-g2')$q$, 'P0001', 'NOT_FOUND');
  ASSERT (SELECT status FROM public.applications WHERE id = 'ga-1') = 'shortlisted';

  ASSERT (SELECT outcome FROM public.confirm_hire('ga-1', 'w-g1')) = 'hired';
  ASSERT (SELECT status FROM public.applications WHERE id = 'ga-1') = 'hired';
  ASSERT (SELECT vacancies_filled FROM public.jobs WHERE id = 'g-near') = 1;
  ASSERT (SELECT status FROM public.jobs WHERE id = 'g-near') = 'filled', 'a single-vacancy job fills';
  ASSERT (SELECT outcome FROM public.confirm_hire('ga-1', 'w-g1')) = 'hired';
  ASSERT (SELECT vacancies_filled FROM public.jobs WHERE id = 'g-near') = 1, 'repeat after hire must not count twice';
END $$;

-- Interview refunds: cancel before the slot refunds once; no-show only inside the window.
INSERT INTO public.scheduled_interviews (id, application_id, worker_id, employer_id, job_id, interview_type, scheduled_at, status) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'ga-1', 'w-g1', 'emp-g', 'g-near', 'call', now() + interval '1 day', 'scheduled'),
  ('aaaaaaaa-0000-4000-8000-000000000002', NULL, 'w-g1', 'emp-g', 'g-near', 'call', now() - interval '3 hours', 'scheduled'),
  ('aaaaaaaa-0000-4000-8000-000000000003', NULL, 'w-g1', 'emp-g', 'g-near', 'call', now() - interval '3 days', 'scheduled');
-- One scheduled interview per application (QE-04): a second one is refused, a closed one makes room.
SELECT pg_temp.expect_error($q$INSERT INTO public.scheduled_interviews (application_id, worker_id, employer_id, job_id, interview_type, scheduled_at, status)
  VALUES ('ga-1', 'w-g1', 'emp-g', 'g-near', 'call', now() + interval '2 days', 'scheduled')$q$, '23505');

SELECT public.spend_credit('emp-g', 'interview_spend', 'aaaaaaaa-0000-4000-8000-000000000001');
SELECT public.spend_credit('emp-g', 'interview_spend', 'aaaaaaaa-0000-4000-8000-000000000002');

DO $$
BEGIN
  ASSERT pg_temp.balance('emp-g') = 3;
  ASSERT (SELECT refunded FROM public.cancel_interview('aaaaaaaa-0000-4000-8000-000000000001', 'emp-g')) = true;
  ASSERT pg_temp.balance('emp-g') = 4;
  ASSERT (SELECT refunded FROM public.cancel_interview('aaaaaaaa-0000-4000-8000-000000000001', 'emp-g')) = false, 'second cancel refunded again';
  ASSERT pg_temp.balance('emp-g') = 4;
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.cancel_interview('aaaaaaaa-0000-4000-8000-000000000001', 'someone-else')$q$, 'P0001', 'NOT_FOUND');

  ASSERT (SELECT refunded FROM public.report_no_show('aaaaaaaa-0000-4000-8000-000000000002', 'emp-g')) = true;
  ASSERT pg_temp.balance('emp-g') = 5;
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.cancel_interview('aaaaaaaa-0000-4000-8000-000000000002', 'emp-g')$q$, 'P0001', 'INTERVIEW_CLOSED');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.report_no_show('aaaaaaaa-0000-4000-8000-000000000003', 'emp-g')$q$, 'P0001', 'NO_SHOW_WINDOW');
  ASSERT pg_temp.ledger_sum('emp-g') = pg_temp.balance('emp-g'), 'ledger must add up to the balance';
END $$;

-- Active-job limit: assert_job_slot() refuses once a verified employer has 3 open or draft jobs.
-- Active now: g-mid (open) and g-far (draft); g-near was filled by the hire above.
DO $$
BEGIN
  PERFORM public.assert_job_slot('emp-g');
  INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, status) VALUES
    ('lim-1', 'emp-g', 'A', 'd', 'x', 'full-time', 'Pune', 'Pune', 'open');
  PERFORM pg_temp.expect_error($q$SELECT public.assert_job_slot('emp-g')$q$, 'P0001', 'PLAN_LIMIT');
  UPDATE public.jobs SET status = 'closed' WHERE id = 'g-mid';
  PERFORM public.assert_job_slot('emp-g');
  -- A plan raises the limit.
  UPDATE public.jobs SET status = 'open' WHERE id = 'g-mid';
  INSERT INTO public.subscriptions (employer_id, plan, credits_per_month, max_active_jobs, price, status)
    VALUES ('emp-g', 'starter', 15, 5, 499, 'active');
  PERFORM public.assert_job_slot('emp-g');
END $$;

ROLLBACK;
