-- migrate:up
-- Hot-path fixes from the wave-3 volume review (_reports/WAVE3-S2.md), measured on 100x data: 250k workers, 100k jobs,
-- 1M applications.

-- employer_in_good_standing() runs once per candidate row in the job feed, its count, search, jobs_near and recommend_jobs.
-- A function with SET search_path pays for a configuration save and restore on every call, about 9 us, so the
-- feed count over 43k open jobs took 400 ms. Without the SET it takes 90 ms. Removing it is safe here:
-- * the function is SECURITY INVOKER, so it can never run with more rights than its caller;
-- * every table in the body is schema-qualified, and the built-in operators resolve from pg_catalog, which is searched first;
-- * the app role cannot create objects (create_app_role.sql), so it cannot shadow anything.
-- The hot SQL helpers norm_texts, geo_distance_km and jobs_near are left unset for the same reason.
CREATE OR REPLACE FUNCTION public.employer_in_good_standing(p_employer_id text)
RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
  SELECT p_employer_id IS NULL OR EXISTS (
    SELECT 1
      FROM public.users u
      LEFT JOIN public.employer_profiles ep ON ep.user_id = u.id
     WHERE u.id = p_employer_id
       AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL
       AND coalesce(ep.verification_status, 'pending') <> 'rejected'
  )
$$;

-- Browse workers matches the search term against full_name OR city OR bio. full_name and city already have trigram
-- indexes; without one on bio the OR cannot use any of them, and every search scanned all worker profiles (220 ms).
CREATE INDEX IF NOT EXISTS idx_worker_profiles_bio_trgm ON public.worker_profiles USING gin (bio gin_trgm_ops);

-- The admin worker queue lists pending profiles oldest first. Without this index it sorts every pending row (70 ms at 60k).
CREATE INDEX IF NOT EXISTS idx_worker_profiles_pending_queue ON public.worker_profiles (created_at)
  WHERE verification_status = 'pending' AND deleted_at IS NULL;

-- migrate:down
DROP INDEX IF EXISTS public.idx_worker_profiles_pending_queue;
DROP INDEX IF EXISTS public.idx_worker_profiles_bio_trgm;
CREATE OR REPLACE FUNCTION public.employer_in_good_standing(p_employer_id text)
RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT p_employer_id IS NULL OR EXISTS (
    SELECT 1
      FROM public.users u
      LEFT JOIN public.employer_profiles ep ON ep.user_id = u.id
     WHERE u.id = p_employer_id
       AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL
       AND coalesce(ep.verification_status, 'pending') <> 'rejected'
  )
$$;
