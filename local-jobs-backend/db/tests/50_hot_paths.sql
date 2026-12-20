-- Hot paths (20261220160000): employer_in_good_standing() keeps its meaning without a pinned search_path, and the
-- feed, browse and admin-queue indexes exist. Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role, is_active, deleted_at) VALUES
  ('hp-ok',       '+910000005001', 'employer', true,  NULL),
  ('hp-noprof',   '+910000005002', 'employer', true,  NULL),
  ('hp-banned',   '+910000005003', 'employer', false, NULL),
  ('hp-deleted',  '+910000005004', 'employer', true,  now()),
  ('hp-rejected', '+910000005005', 'employer', true,  NULL);
INSERT INTO public.employer_profiles (user_id, business_name, verification_status) VALUES
  ('hp-ok', 'Good Co', 'approved'),
  ('hp-banned', 'Banned Co', 'approved'),
  ('hp-deleted', 'Gone Co', 'approved'),
  ('hp-rejected', 'Rejected Co', 'rejected');

DO $$
BEGIN
  ASSERT public.employer_in_good_standing('hp-ok'), 'an approved employer is in good standing';
  ASSERT public.employer_in_good_standing('hp-noprof'), 'an employer without a profile yet is in good standing';
  ASSERT public.employer_in_good_standing(NULL), 'a job without an employer is not hidden';
  ASSERT NOT public.employer_in_good_standing('hp-banned'), 'a banned employer is hidden';
  ASSERT NOT public.employer_in_good_standing('hp-deleted'), 'a removed employer is hidden';
  ASSERT NOT public.employer_in_good_standing('hp-rejected'), 'a rejected employer is hidden';
  ASSERT NOT public.employer_in_good_standing('hp-nobody'), 'an unknown id is hidden';

  -- A pinned search_path costs a configuration save and restore on every row of the feed (see the migration).
  ASSERT (SELECT p.proconfig IS NULL AND NOT p.prosecdef FROM pg_catalog.pg_proc p
           WHERE p.oid = 'public.employer_in_good_standing(text)'::regprocedure),
    'employer_in_good_standing must stay SECURITY INVOKER without SET clauses';

  ASSERT to_regclass('public.idx_worker_profiles_bio_trgm') IS NOT NULL, 'browse search index missing';
  ASSERT to_regclass('public.idx_worker_profiles_pending_queue') IS NOT NULL, 'admin worker queue index missing';
END $$;

ROLLBACK;
