-- migrate:up
-- Automatic ID check and trust-aware ordering.
--  * id_check: what the automatic Aadhaar check concluded. `passed` approves the worker without an admin; any other value
--    sends the worker to the admin's ID queue with that reason. NULL means no check has finished yet.
--  * aadhaar_sha256: the uploaded image's hash, so the same file on two accounts is caught. Cleared on erasure.
--  * worker_trust_points / employer_trust_points: up to 10 sort points for a verified, filled-in profile. They only order
--    results inside the same tier (good before close); the score and tier people see are unchanged.
ALTER TABLE public.worker_profiles ADD COLUMN IF NOT EXISTS id_check text;
ALTER TABLE public.worker_profiles ADD COLUMN IF NOT EXISTS aadhaar_sha256 text;
ALTER TABLE public.worker_profiles DROP CONSTRAINT IF EXISTS worker_profiles_id_check_check;
ALTER TABLE public.worker_profiles ADD CONSTRAINT worker_profiles_id_check_check
  CHECK (id_check IN ('passed', 'name_mismatch', 'duplicate', 'unreadable'));

CREATE INDEX IF NOT EXISTS idx_worker_profiles_aadhaar_last4
  ON public.worker_profiles (aadhaar_last4) WHERE deleted_at IS NULL AND aadhaar_last4 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_worker_profiles_aadhaar_sha256
  ON public.worker_profiles (aadhaar_sha256) WHERE deleted_at IS NULL AND aadhaar_sha256 IS NOT NULL;

-- 6 for an approved ID, 2 for a photo, 2 for a voice intro.
CREATE OR REPLACE FUNCTION public.worker_trust_points(p_worker public.worker_profiles)
RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT CASE WHEN p_worker.verification_status = 'approved' THEN 6 ELSE 0 END
       + CASE WHEN pg_catalog.btrim(coalesce(p_worker.photo_url, '')) <> '' THEN 2 ELSE 0 END
       + CASE WHEN pg_catalog.btrim(coalesce(p_worker.voice_intro_url, '')) <> '' THEN 2 ELSE 0 END
$$;

-- 6 for an approved business, 2 for a logo, 2 for an uploaded business proof.
CREATE OR REPLACE FUNCTION public.employer_trust_points(p_employer_id text)
RETURNS integer
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT coalesce((
    SELECT CASE WHEN e.verification_status = 'approved' THEN 6 ELSE 0 END
         + CASE WHEN pg_catalog.btrim(coalesce(e.company_logo_url, '')) <> '' THEN 2 ELSE 0 END
         + CASE WHEN pg_catalog.btrim(coalesce(e.business_license_url, e.gst_certificate_url, '')) <> '' THEN 2 ELSE 0 END
      FROM public.employer_profiles e
     WHERE e.user_id = p_employer_id AND e.deleted_at IS NULL), 0)
$$;

-- Rebuilt from 20261220150000; the only change is the trust points in `ranked` and the ORDER BY.
CREATE OR REPLACE FUNCTION public.recommend_jobs(p_worker_id text, p_limit integer, p_offset integer)
RETURNS TABLE (job_id text, score integer, distance_km double precision, total bigint)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH me AS MATERIALIZED (
    SELECT w.latitude::double precision AS lat, pg_catalog.lower(pg_catalog.btrim(w.city)) AS city, public.norm_texts(w.preferred_locations) AS prefs,
           (w.latitude - 100 / 111.0)::numeric AS lat_lo, (w.latitude + 100 / 111.0)::numeric AS lat_hi,
           (w.longitude - 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(w.latitude::double precision)), 0.01)))::numeric AS lng_lo,
           (w.longitude + 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(w.latitude::double precision)), 0.01)))::numeric AS lng_hi
      FROM public.worker_profiles w
      JOIN public.users u ON u.id = w.user_id AND u.role = 'worker' AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL
     WHERE w.user_id = p_worker_id AND w.deleted_at IS NULL AND w.verification_status <> 'rejected'
       AND (pg_catalog.cardinality(coalesce(w.skills, '{}')) > 0 OR pg_catalog.cardinality(coalesce(w.preferred_job_types, '{}')) > 0)
  ),
  nearby AS MATERIALIZED (
    SELECT j.id FROM public.jobs j
     WHERE j.status = 'open' AND j.deleted_at IS NULL AND j.latitude BETWEEN (SELECT lat_lo FROM me) AND (SELECT lat_hi FROM me)
       AND j.longitude BETWEEN (SELECT lng_lo FROM me) AND (SELECT lng_hi FROM me)
    UNION
    SELECT j.id FROM public.jobs j
     WHERE j.status = 'open' AND j.deleted_at IS NULL AND pg_catalog.lower(pg_catalog.btrim(j.city)) = (SELECT city FROM me)
    UNION
    SELECT j.id FROM public.jobs j
     WHERE j.status = 'open' AND j.deleted_at IS NULL AND pg_catalog.lower(pg_catalog.btrim(j.city)) = ANY ((SELECT prefs FROM me)::text[])
  ),
  ranked AS (
    SELECT j.id AS job_id, j.created_at, m.score, m.reasons, public.employer_trust_points(j.employer_id) AS trust
      FROM nearby n
      JOIN public.jobs j ON j.id = n.id
     CROSS JOIN LATERAL public.match_score(j, (SELECT w FROM public.worker_profiles w WHERE w.user_id = p_worker_id)) m
     WHERE EXISTS (SELECT 1 FROM me)
       AND public.employer_in_good_standing(j.employer_id)
       AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = j.id AND a.worker_id = p_worker_id AND a.status <> 'withdrawn')
  )
  SELECT r.job_id, r.score, (r.reasons->>'distance_km')::double precision, pg_catalog.count(*) OVER ()
    FROM ranked r
   WHERE r.score >= 50
   ORDER BY (r.score >= 70) DESC, r.score + r.trust DESC, r.created_at DESC, r.job_id
   LIMIT p_limit OFFSET p_offset
$$;

-- Rebuilt from 20261220220000; the only change is the trust points in `ranked` and the ORDER BY.
CREATE OR REPLACE FUNCTION public.recommend_workers(p_job_id text, p_limit integer, p_offset integer)
RETURNS TABLE (worker_id text, score integer, distance_km double precision, total bigint)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH this_job AS MATERIALIZED (
    SELECT j.latitude::double precision AS lat, j.longitude::double precision AS lng,
           pg_catalog.lower(pg_catalog.btrim(j.city)) AS city,
           (j.latitude - 100 / 111.0)::numeric AS lat_lo, (j.latitude + 100 / 111.0)::numeric AS lat_hi,
           (j.longitude - 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(j.latitude::double precision)), 0.01)))::numeric AS lng_lo,
           (j.longitude + 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(j.latitude::double precision)), 0.01)))::numeric AS lng_hi
      FROM public.jobs j
     WHERE j.id = p_job_id AND j.status = 'open' AND j.deleted_at IS NULL AND public.employer_in_good_standing(j.employer_id)
  ),
  prefers AS MATERIALIZED (
    SELECT w.user_id FROM public.worker_profiles w
     WHERE w.deleted_at IS NULL AND public.norm_texts(w.preferred_locations) @> ARRAY[(SELECT city FROM this_job)]
  ),
  pool AS MATERIALIZED (
    SELECT w.user_id, w.latitude, w.longitude, coalesce(w.updated_at, w.created_at) AS touched,
           (pg_catalog.lower(pg_catalog.btrim(w.city)) = (SELECT city FROM this_job) OR w.user_id IN (SELECT user_id FROM prefers)) AS local
      FROM public.worker_profiles w
     WHERE EXISTS (SELECT 1 FROM this_job)
       AND w.deleted_at IS NULL
       AND ((w.latitude BETWEEN (SELECT lat_lo FROM this_job) AND (SELECT lat_hi FROM this_job)
             AND w.longitude BETWEEN (SELECT lng_lo FROM this_job) AND (SELECT lng_hi FROM this_job))
            OR pg_catalog.lower(pg_catalog.btrim(w.city)) = (SELECT city FROM this_job)
            OR public.norm_texts(w.preferred_locations) @> ARRAY[(SELECT city FROM this_job)])
       AND w.verification_status <> 'rejected'
       AND (pg_catalog.cardinality(coalesce(w.skills, '{}')) > 0 OR pg_catalog.cardinality(coalesce(w.preferred_job_types, '{}')) > 0)
       AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = p_job_id AND a.worker_id = w.user_id AND a.status <> 'withdrawn')
       AND NOT EXISTS (SELECT 1 FROM public.job_match_exclusions x WHERE x.job_id = p_job_id AND x.worker_id = w.user_id)
  ),
  points AS MATERIALIZED (
    SELECT pt.latitude, pt.longitude,
           public.geo_distance_km(pt.latitude::double precision, pt.longitude::double precision,
                                  (SELECT lat FROM this_job), (SELECT lng FROM this_job)) AS km
      FROM (SELECT DISTINCT p.latitude, p.longitude FROM pool p WHERE p.latitude IS NOT NULL AND p.longitude IS NOT NULL) pt
  ),
  ordered AS MATERIALIZED (
    SELECT p.user_id
      FROM pool p
      LEFT JOIN points pt ON pt.latitude = p.latitude AND pt.longitude = p.longitude
     ORDER BY p.local DESC, pt.km ASC NULLS LAST, p.touched DESC NULLS LAST, p.user_id
  ),
  candidates AS MATERIALIZED (
    SELECT o.user_id FROM ordered o
     WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = o.user_id AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL)
     LIMIT public.recommend_workers_candidate_cap()
  ),
  ranked AS (
    SELECT w.user_id AS worker_id, m.score, m.reasons, public.worker_trust_points(w) AS trust
      FROM candidates c
      JOIN public.worker_profiles w ON w.user_id = c.user_id
     CROSS JOIN LATERAL public.match_score((SELECT j FROM public.jobs j WHERE j.id = p_job_id), w) m
  )
  SELECT r.worker_id, r.score, (r.reasons->>'distance_km')::double precision, pg_catalog.count(*) OVER ()
    FROM ranked r
   WHERE r.score >= 50
   ORDER BY (r.score >= 70) DESC, r.score + r.trust DESC, r.worker_id
   LIMIT p_limit OFFSET p_offset
$$;

REVOKE EXECUTE ON FUNCTION public.worker_trust_points(public.worker_profiles) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.employer_trust_points(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.worker_trust_points(public.worker_profiles) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.employer_trust_points(text) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
-- Restores recommend_jobs from 20261220150000 and recommend_workers from 20261220220000.
CREATE OR REPLACE FUNCTION public.recommend_jobs(p_worker_id text, p_limit integer, p_offset integer)
RETURNS TABLE (job_id text, score integer, distance_km double precision, total bigint)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH me AS MATERIALIZED (
    SELECT w.latitude::double precision AS lat, pg_catalog.lower(pg_catalog.btrim(w.city)) AS city, public.norm_texts(w.preferred_locations) AS prefs,
           (w.latitude - 100 / 111.0)::numeric AS lat_lo, (w.latitude + 100 / 111.0)::numeric AS lat_hi,
           (w.longitude - 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(w.latitude::double precision)), 0.01)))::numeric AS lng_lo,
           (w.longitude + 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(w.latitude::double precision)), 0.01)))::numeric AS lng_hi
      FROM public.worker_profiles w
      JOIN public.users u ON u.id = w.user_id AND u.role = 'worker' AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL
     WHERE w.user_id = p_worker_id AND w.deleted_at IS NULL AND w.verification_status <> 'rejected'
       AND (pg_catalog.cardinality(coalesce(w.skills, '{}')) > 0 OR pg_catalog.cardinality(coalesce(w.preferred_job_types, '{}')) > 0)
  ),
  nearby AS MATERIALIZED (
    SELECT j.id FROM public.jobs j
     WHERE j.status = 'open' AND j.deleted_at IS NULL AND j.latitude BETWEEN (SELECT lat_lo FROM me) AND (SELECT lat_hi FROM me)
       AND j.longitude BETWEEN (SELECT lng_lo FROM me) AND (SELECT lng_hi FROM me)
    UNION
    SELECT j.id FROM public.jobs j
     WHERE j.status = 'open' AND j.deleted_at IS NULL AND pg_catalog.lower(pg_catalog.btrim(j.city)) = (SELECT city FROM me)
    UNION
    SELECT j.id FROM public.jobs j
     WHERE j.status = 'open' AND j.deleted_at IS NULL AND pg_catalog.lower(pg_catalog.btrim(j.city)) = ANY ((SELECT prefs FROM me)::text[])
  ),
  ranked AS (
    SELECT j.id AS job_id, j.created_at, m.score, m.reasons
      FROM nearby n
      JOIN public.jobs j ON j.id = n.id
     CROSS JOIN LATERAL public.match_score(j, (SELECT w FROM public.worker_profiles w WHERE w.user_id = p_worker_id)) m
     WHERE EXISTS (SELECT 1 FROM me)
       AND public.employer_in_good_standing(j.employer_id)
       AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = j.id AND a.worker_id = p_worker_id AND a.status <> 'withdrawn')
  )
  SELECT r.job_id, r.score, (r.reasons->>'distance_km')::double precision, pg_catalog.count(*) OVER ()
    FROM ranked r
   WHERE r.score >= 50
   ORDER BY r.score DESC, r.created_at DESC, r.job_id
   LIMIT p_limit OFFSET p_offset
$$;

CREATE OR REPLACE FUNCTION public.recommend_workers(p_job_id text, p_limit integer, p_offset integer)
RETURNS TABLE (worker_id text, score integer, distance_km double precision, total bigint)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH this_job AS MATERIALIZED (
    SELECT j.latitude::double precision AS lat, j.longitude::double precision AS lng,
           pg_catalog.lower(pg_catalog.btrim(j.city)) AS city,
           (j.latitude - 100 / 111.0)::numeric AS lat_lo, (j.latitude + 100 / 111.0)::numeric AS lat_hi,
           (j.longitude - 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(j.latitude::double precision)), 0.01)))::numeric AS lng_lo,
           (j.longitude + 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(j.latitude::double precision)), 0.01)))::numeric AS lng_hi
      FROM public.jobs j
     WHERE j.id = p_job_id AND j.status = 'open' AND j.deleted_at IS NULL AND public.employer_in_good_standing(j.employer_id)
  ),
  prefers AS MATERIALIZED (
    SELECT w.user_id FROM public.worker_profiles w
     WHERE w.deleted_at IS NULL AND public.norm_texts(w.preferred_locations) @> ARRAY[(SELECT city FROM this_job)]
  ),
  pool AS MATERIALIZED (
    SELECT w.user_id, w.latitude, w.longitude, coalesce(w.updated_at, w.created_at) AS touched,
           (pg_catalog.lower(pg_catalog.btrim(w.city)) = (SELECT city FROM this_job) OR w.user_id IN (SELECT user_id FROM prefers)) AS local
      FROM public.worker_profiles w
     WHERE EXISTS (SELECT 1 FROM this_job)
       AND w.deleted_at IS NULL
       AND ((w.latitude BETWEEN (SELECT lat_lo FROM this_job) AND (SELECT lat_hi FROM this_job)
             AND w.longitude BETWEEN (SELECT lng_lo FROM this_job) AND (SELECT lng_hi FROM this_job))
            OR pg_catalog.lower(pg_catalog.btrim(w.city)) = (SELECT city FROM this_job)
            OR public.norm_texts(w.preferred_locations) @> ARRAY[(SELECT city FROM this_job)])
       AND w.verification_status <> 'rejected'
       AND (pg_catalog.cardinality(coalesce(w.skills, '{}')) > 0 OR pg_catalog.cardinality(coalesce(w.preferred_job_types, '{}')) > 0)
       AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = p_job_id AND a.worker_id = w.user_id AND a.status <> 'withdrawn')
       AND NOT EXISTS (SELECT 1 FROM public.job_match_exclusions x WHERE x.job_id = p_job_id AND x.worker_id = w.user_id)
  ),
  points AS MATERIALIZED (
    SELECT pt.latitude, pt.longitude,
           public.geo_distance_km(pt.latitude::double precision, pt.longitude::double precision,
                                  (SELECT lat FROM this_job), (SELECT lng FROM this_job)) AS km
      FROM (SELECT DISTINCT p.latitude, p.longitude FROM pool p WHERE p.latitude IS NOT NULL AND p.longitude IS NOT NULL) pt
  ),
  ordered AS MATERIALIZED (
    SELECT p.user_id
      FROM pool p
      LEFT JOIN points pt ON pt.latitude = p.latitude AND pt.longitude = p.longitude
     ORDER BY p.local DESC, pt.km ASC NULLS LAST, p.touched DESC NULLS LAST, p.user_id
  ),
  candidates AS MATERIALIZED (
    SELECT o.user_id FROM ordered o
     WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = o.user_id AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL)
     LIMIT public.recommend_workers_candidate_cap()
  ),
  ranked AS (
    SELECT w.user_id AS worker_id, m.score, m.reasons
      FROM candidates c
      JOIN public.worker_profiles w ON w.user_id = c.user_id
     CROSS JOIN LATERAL public.match_score((SELECT j FROM public.jobs j WHERE j.id = p_job_id), w) m
  )
  SELECT r.worker_id, r.score, (r.reasons->>'distance_km')::double precision, pg_catalog.count(*) OVER ()
    FROM ranked r
   WHERE r.score >= 50
   ORDER BY r.score DESC, r.worker_id
   LIMIT p_limit OFFSET p_offset
$$;

DROP FUNCTION IF EXISTS public.worker_trust_points(public.worker_profiles);
DROP FUNCTION IF EXISTS public.employer_trust_points(text);
DROP INDEX IF EXISTS public.idx_worker_profiles_aadhaar_sha256;
DROP INDEX IF EXISTS public.idx_worker_profiles_aadhaar_last4;
ALTER TABLE public.worker_profiles DROP CONSTRAINT IF EXISTS worker_profiles_id_check_check;
ALTER TABLE public.worker_profiles DROP COLUMN IF EXISTS aadhaar_sha256;
ALTER TABLE public.worker_profiles DROP COLUMN IF EXISTS id_check;
