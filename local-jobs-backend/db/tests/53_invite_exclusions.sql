-- send_job_invite (20261220240000): a worker an admin hid from the job's suggestions cannot be invited to it (WORKER_EXCLUDED),
-- stays invitable for another job, and an invite sent earlier stays a no-op. Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role, is_verified) VALUES ('ix-emp', '+910000005301', 'employer', true);
INSERT INTO public.employer_profiles (user_id, business_name, verification_status) VALUES ('ix-emp', 'Ix Co', 'approved');
INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, state, status,
                         required_skills, salary_min, salary_max, salary_type, vacancies)
  VALUES ('ix-job-a', 'ix-emp', 'Driver', 'd', 'driver', 'full-time', 'Indore', 'Indore', 'Madhya Pradesh', 'open', ARRAY['driving'], 12000, 15000, 'monthly', 1),
         ('ix-job-b', 'ix-emp', 'Driver 2', 'd', 'driver', 'full-time', 'Indore', 'Indore', 'Madhya Pradesh', 'open', ARRAY['driving'], 12000, 15000, 'monthly', 1);
INSERT INTO public.users (id, phone, role, is_verified) VALUES ('ix-w', '+910000005302', 'worker', true), ('ix-w2', '+910000005303', 'worker', true);
INSERT INTO public.worker_profiles (user_id, full_name, city, state, skills, preferred_job_types, minimum_salary, experience_years, verification_status)
  VALUES ('ix-w', 'Ix Worker', 'Indore', 'Madhya Pradesh', ARRAY['driving'], ARRAY['driver'], 12000, 5, 'approved'),
         ('ix-w2', 'Ix Worker 2', 'Indore', 'Madhya Pradesh', ARRAY['driving'], ARRAY['driver'], 12000, 5, 'approved');

DO $$
DECLARE v_err text;
BEGIN
  -- Invited before the exclusion: still a no-op, not an error.
  PERFORM 1 FROM public.send_job_invite('ix-emp', 'ix-job-a', 'ix-w2');
  INSERT INTO public.job_match_exclusions (job_id, worker_id, reason_code) VALUES ('ix-job-a', 'ix-w', 'policy_violation'), ('ix-job-a', 'ix-w2', 'policy_violation');
  ASSERT NOT (SELECT created FROM public.send_job_invite('ix-emp', 'ix-job-a', 'ix-w2')), 'an invite sent before the exclusion stays a no-op';

  BEGIN
    PERFORM public.send_job_invite('ix-emp', 'ix-job-a', 'ix-w');
    v_err := 'no error';
  EXCEPTION WHEN raise_exception THEN v_err := SQLERRM;
  END;
  ASSERT v_err = 'WORKER_EXCLUDED', 'an excluded worker is refused, got: ' || v_err;
  ASSERT NOT EXISTS (SELECT 1 FROM public.job_invites WHERE job_id = 'ix-job-a' AND worker_id = 'ix-w'), 'no invite row was written';

  ASSERT (SELECT created FROM public.send_job_invite('ix-emp', 'ix-job-b', 'ix-w')), 'the same worker can be invited to another job';

  DELETE FROM public.job_match_exclusions WHERE job_id = 'ix-job-a' AND worker_id = 'ix-w';
  ASSERT (SELECT created FROM public.send_job_invite('ix-emp', 'ix-job-a', 'ix-w')), 'invitable again once included';
END $$;

ROLLBACK;
