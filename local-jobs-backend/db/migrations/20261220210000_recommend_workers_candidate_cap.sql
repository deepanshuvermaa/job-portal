-- migrate:up
-- recommend_workers() scored every eligible worker within 100 km, the job's city or a matching preferred location:
-- 47k match_score() calls (1.6 s) for one job in a busy city at 100x data (_reports/WAVE3-S2.md, S2-04).
-- It now scores only the nearest candidates, ordered like this:
--   1. same city or preferred location first (match_score gives them the full or the city distance credit);
--   2. then distance from the job, unknown distance last;
--   3. then the most recently updated profile (exact ties are common, because a worker's coordinates are their
--      city's), then user_id.
-- Ineligible workers (inactive, rejected, no skills or job types, already applied) are removed before the cap, so
-- they never take a slot. `total` now counts the matches among the capped candidates.
-- Cost: the distance is computed once per distinct point and the account check stops at the cap, so a job with 47k
-- workers nearby takes about 150 ms instead of 1.6 s (100x harness, WAVE3-S2.md). `candidates` reads `ordered` in
-- its stored order: a MATERIALIZED CTE is scanned in the order it was written.
-- Signature and result columns are unchanged. match_score() is not touched.

-- The cap, as one documented constant. Change it here only.
CREATE OR REPLACE FUNCTION public.recommend_workers_candidate_cap()
RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT 1000 $$;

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
  ),
  -- Worker coordinates are mostly their city's, so the distance is computed once per distinct point.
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
  -- Walks the ordered pool and stops at the cap, so the account check runs for about cap rows, not the whole pool.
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

REVOKE EXECUTE ON FUNCTION public.recommend_workers_candidate_cap() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.recommend_workers_candidate_cap() TO localjobs_app;
  END IF;
END $$;

-- migrate:down
-- Restores the uncapped body from 20261220150000_match_score_and_recommend.
CREATE OR REPLACE FUNCTION public.recommend_workers(p_job_id text, p_limit integer, p_offset integer)
RETURNS TABLE (worker_id text, score integer, distance_km double precision, total bigint)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH this_job AS MATERIALIZED (
    SELECT j.latitude AS lat, pg_catalog.lower(pg_catalog.btrim(j.city)) AS city,
           (j.latitude - 100 / 111.0)::numeric AS lat_lo, (j.latitude + 100 / 111.0)::numeric AS lat_hi,
           (j.longitude - 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(j.latitude::double precision)), 0.01)))::numeric AS lng_lo,
           (j.longitude + 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(j.latitude::double precision)), 0.01)))::numeric AS lng_hi
      FROM public.jobs j
     WHERE j.id = p_job_id AND j.status = 'open' AND j.deleted_at IS NULL AND public.employer_in_good_standing(j.employer_id)
  ),
  nearby AS MATERIALIZED (
    SELECT w.user_id FROM public.worker_profiles w
     WHERE w.deleted_at IS NULL AND w.latitude BETWEEN (SELECT lat_lo FROM this_job) AND (SELECT lat_hi FROM this_job)
       AND w.longitude BETWEEN (SELECT lng_lo FROM this_job) AND (SELECT lng_hi FROM this_job)
    UNION
    SELECT w.user_id FROM public.worker_profiles w
     WHERE w.deleted_at IS NULL AND pg_catalog.lower(pg_catalog.btrim(w.city)) = (SELECT city FROM this_job)
    UNION
    SELECT w.user_id FROM public.worker_profiles w
     WHERE w.deleted_at IS NULL AND public.norm_texts(w.preferred_locations) @> ARRAY[(SELECT city FROM this_job)]
  ),
  ranked AS (
    SELECT w.user_id AS worker_id, m.score, m.reasons
      FROM nearby n
      JOIN public.worker_profiles w ON w.user_id = n.user_id
      JOIN LATERAL (SELECT 1 FROM public.users u WHERE u.id = w.user_id AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL OFFSET 0) alive ON true
     CROSS JOIN LATERAL public.match_score((SELECT j FROM public.jobs j WHERE j.id = p_job_id), w) m
     WHERE EXISTS (SELECT 1 FROM this_job)
       AND w.verification_status <> 'rejected'
       AND (pg_catalog.cardinality(coalesce(w.skills, '{}')) > 0 OR pg_catalog.cardinality(coalesce(w.preferred_job_types, '{}')) > 0)
       AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = p_job_id AND a.worker_id = w.user_id AND a.status <> 'withdrawn')
  )
  SELECT r.worker_id, r.score, (r.reasons->>'distance_km')::double precision, pg_catalog.count(*) OVER ()
    FROM ranked r
   WHERE r.score >= 50
   ORDER BY r.score DESC, r.worker_id
   LIMIT p_limit OFFSET p_offset
$$;
DROP FUNCTION IF EXISTS public.recommend_workers_candidate_cap();
