-- Profile completion columns: vocabularies are enforced by CHECKs, and the backfill maps years to bands.
-- Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES ('w-p1', '+910000000701', 'worker'), ('e-p1', '+910000000702', 'employer');
INSERT INTO public.worker_profiles (user_id, full_name) VALUES ('w-p1', 'Asha');
INSERT INTO public.employer_profiles (user_id, business_name) VALUES ('e-p1', 'Asha Stores');

UPDATE public.worker_profiles
SET experience_band = '3_5', shift = 'night', languages = ARRAY['hi', 'mr'], locality = 'Kothrud', voice_intro_url = 'https://example.test/v.webm'
WHERE user_id = 'w-p1';
UPDATE public.employer_profiles SET locality = 'Camp' WHERE user_id = 'e-p1';

DO $$
BEGIN
  ASSERT (SELECT experience_band FROM public.worker_profiles WHERE user_id = 'w-p1') = '3_5', 'experience band not stored';
  ASSERT (SELECT languages FROM public.worker_profiles WHERE user_id = 'w-p1') = ARRAY['hi', 'mr'], 'languages not stored';
  ASSERT (SELECT locality FROM public.employer_profiles WHERE user_id = 'e-p1') = 'Camp', 'employer locality not stored';
  PERFORM pg_temp.expect_error($q$UPDATE public.worker_profiles SET experience_band = 'ten' WHERE user_id = 'w-p1'$q$, '23514');
  PERFORM pg_temp.expect_error($q$UPDATE public.worker_profiles SET shift = 'evening' WHERE user_id = 'w-p1'$q$, '23514');
  PERFORM pg_temp.expect_error($q$UPDATE public.worker_profiles SET languages = ARRAY['hi', 'klingon'] WHERE user_id = 'w-p1'$q$, '23514');
  PERFORM pg_temp.expect_error($q$UPDATE public.worker_profiles SET locality = repeat('x', 101) WHERE user_id = 'w-p1'$q$, '23514');
  PERFORM pg_temp.expect_error($q$UPDATE public.employer_profiles SET locality = repeat('x', 101) WHERE user_id = 'e-p1'$q$, '23514');
END $$;

ROLLBACK;
