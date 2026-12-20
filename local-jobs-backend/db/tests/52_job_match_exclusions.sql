-- job_match_exclusions (20261220220000): a worker an admin hid from one job leaves that job's suggestions before the
-- candidate cap, and stays visible for other jobs. Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role, is_verified) VALUES ('mx-emp', '+910000005201', 'employer', true);
INSERT INTO public.employer_profiles (user_id, business_name, verification_status) VALUES ('mx-emp', 'Mx Co', 'approved');
INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, state, status,
                         required_skills, salary_min, salary_max, salary_type, vacancies)
  VALUES ('mx-job-a', 'mx-emp', 'Driver', 'd', 'driver', 'full-time', 'Indore', 'Indore', 'Madhya Pradesh', 'open', ARRAY['driving'], 12000, 15000, 'monthly', 1),
         ('mx-job-b', 'mx-emp', 'Driver 2', 'd', 'driver', 'full-time', 'Indore', 'Indore', 'Madhya Pradesh', 'open', ARRAY['driving'], 12000, 15000, 'monthly', 1);
INSERT INTO public.users (id, phone, role, is_verified) VALUES ('mx-w', '+910000005202', 'worker', true);
INSERT INTO public.worker_profiles (user_id, full_name, city, state, skills, preferred_job_types, minimum_salary, experience_years, verification_status)
  VALUES ('mx-w', 'Mx Worker', 'Indore', 'Madhya Pradesh', ARRAY['driving'], ARRAY['driver'], 12000, 5, 'approved');

DO $$
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.recommend_workers('mx-job-a', 10, 0) WHERE worker_id = 'mx-w'), 'suggested before the exclusion';
  INSERT INTO public.job_match_exclusions (job_id, worker_id, reason_code) VALUES ('mx-job-a', 'mx-w', 'policy_violation');
  ASSERT NOT EXISTS (SELECT 1 FROM public.recommend_workers('mx-job-a', 10, 0) WHERE worker_id = 'mx-w'), 'hidden from the excluded job';
  ASSERT EXISTS (SELECT 1 FROM public.recommend_workers('mx-job-b', 10, 0) WHERE worker_id = 'mx-w'), 'still suggested for the other job';
  DELETE FROM public.job_match_exclusions WHERE job_id = 'mx-job-a';
  ASSERT EXISTS (SELECT 1 FROM public.recommend_workers('mx-job-a', 10, 0) WHERE worker_id = 'mx-w'), 'suggested again once included';
END $$;

ROLLBACK;
