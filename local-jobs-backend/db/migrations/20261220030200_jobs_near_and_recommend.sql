-- migrate:up
-- Geo search and matching run in SQL (docs/WAVE2_DESIGN.md §4).

-- Open jobs within p_radius_km of a point, nearest first. The latitude/longitude BETWEEN pair is the
-- bounding-box prefilter: it is served by idx_jobs_open_geo, so the haversine runs only on jobs inside
-- the box. Callers join the ids to their own column list and filters. 111.0 km per degree of latitude
-- slightly under-reads (true value 111.19), which makes the box a bit larger than the circle, never smaller.
CREATE OR REPLACE FUNCTION public.jobs_near(p_lat double precision, p_lng double precision, p_radius_km double precision)
RETURNS TABLE (job_id text, distance_km double precision)
LANGUAGE sql STABLE PARALLEL SAFE
-- No SET search_path, so the planner can inline the body and use idx_jobs_open_geo; names are schema-qualified.
AS $$
  SELECT j.id, d.km
    FROM public.jobs j
   CROSS JOIN LATERAL (
     SELECT public.geo_distance_km(p_lat, p_lng, j.latitude::double precision, j.longitude::double precision) AS km
   ) d
   WHERE j.status = 'open' AND j.deleted_at IS NULL
     AND j.latitude  BETWEEN (p_lat - p_radius_km / 111.0)::numeric AND (p_lat + p_radius_km / 111.0)::numeric
     AND j.longitude BETWEEN (p_lng - p_radius_km / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(p_lat)), 0.01)))::numeric
                         AND (p_lng + p_radius_km / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(p_lat)), 0.01)))::numeric
     AND d.km <= p_radius_km
$$;

-- Ranked matches for a worker. Score out of 100: skills overlap 40, distance 30, salary fit 20, recency 10.
--  * skills: share of the job's required skills the worker has (case-insensitive); 20 when either side lists none.
--  * distance: linear from 30 at the worker's door to 0 at 50 km; without coordinates, same city 25, same state 10.
--  * salary: job pay (converted to monthly) against the worker's minimum: covers it 20, within 10% 10, unknown 10.
--  * recency: linear from 10 for a job posted now to 0 at 30 days.
-- Jobs the worker already applied to are left out. Candidates are jobs within 100 km (box prefilter) or in the
-- worker's state or city, so the scan never covers the whole country.
CREATE OR REPLACE FUNCTION public.recommend_jobs(p_worker_id text, p_limit integer, p_offset integer)
RETURNS TABLE (job_id text, score integer, distance_km double precision, total bigint)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH w AS (
    SELECT wp.latitude::double precision AS lat, wp.longitude::double precision AS lng,
           lower(btrim(wp.city)) AS city, lower(btrim(wp.state)) AS state,
           ARRAY(SELECT lower(btrim(s)) FROM unnest(wp.skills) s) AS skills,
           wp.minimum_salary AS min_salary
      FROM public.worker_profiles wp
     WHERE wp.user_id = p_worker_id AND wp.deleted_at IS NULL
  ),
  scored AS (
    SELECT j.id AS job_id, j.created_at,
           CASE WHEN w.lat IS NOT NULL AND j.latitude IS NOT NULL
                THEN public.geo_distance_km(w.lat, w.lng, j.latitude::double precision, j.longitude::double precision) END AS km,
           CASE
             WHEN coalesce(cardinality(j.required_skills), 0) = 0 OR cardinality(w.skills) = 0 THEN 20
             ELSE round(40.0 * (SELECT count(*) FROM unnest(j.required_skills) s WHERE lower(btrim(s)) = ANY (w.skills))
                        / cardinality(j.required_skills))::integer
           END AS skills_score,
           CASE j.salary_type WHEN 'daily' THEN j.salary_max * 26 WHEN 'hourly' THEN j.salary_max * 208
                              ELSE j.salary_max END AS monthly_max,
           lower(btrim(j.city)) AS j_city, lower(btrim(j.state)) AS j_state,
           w.city AS w_city, w.state AS w_state, w.min_salary
      FROM w
      JOIN public.jobs j ON j.status = 'open' AND j.deleted_at IS NULL
     WHERE NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = j.id AND a.worker_id = p_worker_id)
       AND (
         (w.lat IS NOT NULL
           AND j.latitude  BETWEEN (w.lat - 100 / 111.0)::numeric AND (w.lat + 100 / 111.0)::numeric
           AND j.longitude BETWEEN (w.lng - 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(w.lat)), 0.01)))::numeric
                               AND (w.lng + 100 / (111.0 * greatest(pg_catalog.cos(pg_catalog.radians(w.lat)), 0.01)))::numeric)
         OR lower(btrim(j.state)) = w.state OR lower(btrim(j.city)) = w.city
       )
  ),
  ranked AS (
    SELECT s.job_id, s.created_at, s.km,
           s.skills_score
           + CASE
               WHEN s.km IS NOT NULL THEN round(30 * greatest(0, 1 - s.km / 50))::integer
               WHEN s.j_city = s.w_city THEN 25
               WHEN s.j_state = s.w_state THEN 10
               ELSE 0
             END
           + CASE
               WHEN s.min_salary IS NULL OR s.monthly_max IS NULL THEN 10
               WHEN s.monthly_max >= s.min_salary THEN 20
               WHEN s.monthly_max >= s.min_salary * 0.9 THEN 10
               ELSE 0
             END
           + round(10 * greatest(0, 1 - extract(epoch FROM (pg_catalog.now() - s.created_at)) / (30 * 86400.0)))::integer AS score
      FROM scored s
  )
  SELECT r.job_id, r.score, r.km, count(*) OVER ()
    FROM ranked r
   ORDER BY r.score DESC, r.created_at DESC, r.job_id
   LIMIT p_limit OFFSET p_offset
$$;

REVOKE EXECUTE ON FUNCTION public.jobs_near(double precision, double precision, double precision) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recommend_jobs(text, integer, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.jobs_near(double precision, double precision, double precision) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.recommend_jobs(text, integer, integer) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
DROP FUNCTION IF EXISTS public.recommend_jobs(text, integer, integer);
DROP FUNCTION IF EXISTS public.jobs_near(double precision, double precision, double precision);
