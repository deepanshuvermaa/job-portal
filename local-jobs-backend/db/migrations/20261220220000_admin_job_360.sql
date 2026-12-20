-- migrate:up
-- Admin "Job 360" (CONTRACTS A29): an admin can close one application with its own reason, and hide a worker from one
-- job's suggested workers.

-- An application an admin closed reads "removed by LocalJobs" to the worker, not "the job is gone".
ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_closed_reason_check;
ALTER TABLE public.applications ADD CONSTRAINT applications_closed_reason_check
  CHECK (closed_reason IN ('job_filled', 'job_removed', 'employer_removed', 'job_closed', 'admin_removed'));

CREATE TABLE IF NOT EXISTS public.job_match_exclusions (
  job_id      text        NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  worker_id   text        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  excluded_by text        REFERENCES public.users(id) ON DELETE SET NULL,
  reason_code text        NOT NULL,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, worker_id)
);
CREATE INDEX IF NOT EXISTS idx_job_match_exclusions_worker ON public.job_match_exclusions (worker_id);

-- Rebuilt from 20261220210000 (the candidate cap); the only change is the exclusion check in `pool`.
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
       -- An admin hid this worker from the job's suggestions (job_match_exclusions). Filtered here, before the cap,
       -- so a hidden worker never takes one of the capped candidate slots.
       AND NOT EXISTS (SELECT 1 FROM public.job_match_exclusions x WHERE x.job_id = p_job_id AND x.worker_id = w.user_id)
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

-- migrate:down
-- Restores the body of 20261220210000_recommend_workers_candidate_cap.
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

DROP TABLE IF EXISTS public.job_match_exclusions;
UPDATE public.applications SET closed_reason = 'job_removed' WHERE closed_reason = 'admin_removed';
ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_closed_reason_check;
ALTER TABLE public.applications ADD CONSTRAINT applications_closed_reason_check
  CHECK (closed_reason IN ('job_filled', 'job_removed', 'employer_removed', 'job_closed'));
