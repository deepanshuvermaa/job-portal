-- recommend_workers() scores only the nearest recommend_workers_candidate_cap() candidates (20261220210000):
-- same city first, then distance. A stronger worker further away falls outside the cap once the job's own
-- city fills it. Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

DO $$
BEGIN
  ASSERT public.recommend_workers_candidate_cap() = 1000, 'the documented cap is 1000';
END $$;

INSERT INTO public.users (id, phone, role, is_verified) VALUES ('cap-emp', '+910000005101', 'employer', true);
INSERT INTO public.employer_profiles (user_id, business_name, verification_status) VALUES ('cap-emp', 'Cap Co', 'approved');
INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, state, status,
                         required_skills, salary_min, salary_max, salary_type, vacancies)
  VALUES ('cap-job', 'cap-emp', 'Driver', 'd', 'driver', 'full-time', 'Indore', 'Indore', 'Madhya Pradesh', 'open',
          ARRAY['driving'], 12000, 15000, 'monthly', 1);

-- Exactly cap workers in the job's city, with a weaker profile (no preferred job type, pay too low).
INSERT INTO public.users (id, phone, role, is_verified)
  SELECT 'cap-w' || g, '+9188' || lpad(g::text, 8, '0'), 'worker', true FROM generate_series(1, 1000) g;
INSERT INTO public.worker_profiles (user_id, full_name, city, state, skills, minimum_salary, experience_years, verification_status)
  SELECT 'cap-w' || g, 'Indore ' || g, 'Indore', 'Madhya Pradesh', ARRAY['driving'], 30000, 5, 'approved' FROM generate_series(1, 1000) g;
-- One strong worker 35 km away in Dewas: inside the 100 km box, outside the cap.
INSERT INTO public.users (id, phone, role, is_verified) VALUES ('cap-far', '+910000005102', 'worker', true);
INSERT INTO public.worker_profiles (user_id, full_name, city, state, skills, preferred_job_types, minimum_salary, experience_years, verification_status)
  VALUES ('cap-far', 'Dewas strong', 'Dewas', 'Madhya Pradesh', ARRAY['driving'], ARRAY['driver'], 12000, 5, 'approved');

DO $$
DECLARE
  v_total bigint;
BEGIN
  ASSERT (SELECT latitude FROM public.worker_profiles WHERE user_id = 'cap-far') IS NOT NULL, 'Dewas has coordinates';
  ASSERT NOT EXISTS (SELECT 1 FROM public.recommend_workers('cap-job', 2000, 0) WHERE worker_id = 'cap-far'),
    'a worker beyond the cap must not be scored';
  SELECT max(total) INTO v_total FROM public.recommend_workers('cap-job', 2000, 0);
  ASSERT v_total <= 1000, format('total counts at most the capped candidates, got %s', v_total);

  -- One Indore worker leaves: the next nearest candidate gets the slot.
  UPDATE public.users SET is_active = false WHERE id = 'cap-w1';
  ASSERT EXISTS (SELECT 1 FROM public.recommend_workers('cap-job', 2000, 0) WHERE worker_id = 'cap-far'),
    'an inactive worker must not take a slot';
END $$;

ROLLBACK;
