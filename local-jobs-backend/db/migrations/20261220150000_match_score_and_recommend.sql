-- migrate:up
-- Two-sided matching (CONTRACTS A27): one score definition, used to rank jobs for a worker and workers for a job.
-- Weights out of 100: skills 35, job type 15, distance 20, pay 15, experience 10, freshness 5.
-- A score of 70+ is a "good" match, 50-69 a "close" match, and nothing below 50 is suggested.

-- Lower-cased, trimmed, non-empty entries of a text list. IMMUTABLE and unqualified-search_path-safe so a GIN index
-- on it can serve the preferred-location prefilter.
CREATE OR REPLACE FUNCTION public.norm_texts(p_values text[])
RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT ARRAY(SELECT pg_catalog.lower(pg_catalog.btrim(v)) FROM pg_catalog.unnest(p_values) v WHERE pg_catalog.btrim(v) <> '')
$$;

-- Job categories that people move between easily. A job type outside every family is its own family.
CREATE OR REPLACE FUNCTION public.job_family(p_job_type text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT CASE pg_catalog.lower(pg_catalog.btrim(p_job_type))
    WHEN 'delivery' THEN 'transport'    WHEN 'driver' THEN 'transport'
    WHEN 'mechanic' THEN 'trades'       WHEN 'electrician' THEN 'trades'   WHEN 'plumber' THEN 'trades'
    WHEN 'cook' THEN 'food'             WHEN 'waiter' THEN 'food'
    WHEN 'cleaner' THEN 'facility'      WHEN 'security' THEN 'facility'
    WHEN 'helper' THEN 'labour'         WHEN 'factory-worker' THEN 'labour'
    ELSE pg_catalog.lower(pg_catalog.btrim(p_job_type))
  END
$$;

-- Experience in the bands the app offers: fresher, 1-2, 3-4, 5+ years.
CREATE OR REPLACE FUNCTION public.experience_band(p_years integer)
RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT CASE WHEN coalesce(p_years, 0) <= 0 THEN 0 WHEN p_years <= 2 THEN 1 WHEN p_years <= 4 THEN 2 ELSE 3 END
$$;

-- 70 and above is a good match, 50 to 69 a close one; recommend_jobs and recommend_workers return nothing below 50.
CREATE OR REPLACE FUNCTION public.match_tier(p_score integer)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT CASE WHEN p_score >= 70 THEN 'good' WHEN p_score >= 50 THEN 'close' END
$$;

-- The one scoring definition. Pure: who may be suggested (banned, applied, not open) is decided by the callers.
--  * skills (35): the share of the job's required skills the worker has, ignoring case and spaces. A missing skill counts
--    half when the worker has a similar one (pg_trgm similarity >= 0.35, e.g. "welder" ~ "welding") or prefers a job type in the
--    job's family. A job that lists no skills gives 60%.
--  * job type (15): in the worker's preferred types 100%, same family 50%, no preference given 50%.
--  * distance (20): 100% within 5 km, falling linearly to 0 at 25 km; a job in one of the worker's preferred locations is
--    100%; without coordinates the same city is 50%.
--  * pay (15): the job's top pay (as monthly) covers the worker's minimum (else expected) pay 100%; within 15% below it 50%;
--    unknown on either side 50%.
--  * experience (10): meets the requirement 100%, one band below 50%.
--  * freshness (5): 3 for the job's age and 2 for the profile's last update, each linear over 30 days.
-- reasons carries stable codes with values; the app words them in the user's language.
CREATE OR REPLACE FUNCTION public.match_score(p_job public.jobs, p_worker public.worker_profiles)
RETURNS TABLE (score integer, reasons jsonb)
LANGUAGE plpgsql STABLE
SET search_path = ''
AS $$
DECLARE
  v_req       text[] := public.norm_texts(p_job.required_skills);
  v_have      text[] := public.norm_texts(p_worker.skills);
  v_types     text[] := public.norm_texts(p_worker.preferred_job_types);
  v_family    text   := public.job_family(p_job.job_type);
  v_job_city  text   := pg_catalog.lower(pg_catalog.btrim(p_job.city));
  v_same_family boolean;
  v_n         integer := pg_catalog.cardinality(v_req);
  v_exact     integer := 0;
  v_near      integer := 0;
  v_skills    numeric;
  v_type      numeric;
  v_type_code text;
  v_km        double precision;
  v_pref      boolean;
  v_same_city boolean;
  v_dist      numeric;
  v_floor     numeric;
  v_top       numeric;
  v_pay       numeric;
  v_pay_code  text;
  v_exp       numeric;
  v_exp_code  text;
  v_job_age   numeric;
  v_fresh_job numeric;
  v_fresh_wkr numeric;
BEGIN
  v_same_family := EXISTS (SELECT 1 FROM pg_catalog.unnest(v_types) t WHERE public.job_family(t) = v_family);

  IF v_n > 0 THEN
    SELECT pg_catalog.count(*) FILTER (WHERE r = ANY (v_have)),
           pg_catalog.count(*) FILTER (WHERE r <> ALL (v_have)
             AND (v_same_family OR EXISTS (SELECT 1 FROM pg_catalog.unnest(v_have) h WHERE public.similarity(r, h) >= 0.35)))
      INTO v_exact, v_near
      FROM pg_catalog.unnest(v_req) r;
    v_skills := (v_exact + 0.5 * v_near) / v_n;
  ELSE
    v_skills := 0.6;
  END IF;

  IF pg_catalog.cardinality(v_types) = 0 THEN v_type := 0.5; v_type_code := 'unknown';
  ELSIF pg_catalog.lower(pg_catalog.btrim(p_job.job_type)) = ANY (v_types) THEN v_type := 1; v_type_code := 'same';
  ELSIF v_same_family THEN v_type := 0.5; v_type_code := 'similar';
  ELSE v_type := 0; v_type_code := 'different';
  END IF;

  IF p_worker.latitude IS NOT NULL AND p_worker.longitude IS NOT NULL AND p_job.latitude IS NOT NULL AND p_job.longitude IS NOT NULL THEN
    v_km := public.geo_distance_km(p_worker.latitude::double precision, p_worker.longitude::double precision,
                                   p_job.latitude::double precision, p_job.longitude::double precision);
  END IF;
  v_pref := v_job_city <> '' AND v_job_city = ANY (public.norm_texts(p_worker.preferred_locations));
  v_same_city := v_job_city <> '' AND v_job_city = pg_catalog.lower(pg_catalog.btrim(p_worker.city));
  v_dist := CASE WHEN v_pref THEN 1
                 WHEN v_km IS NOT NULL THEN greatest(0, least(1, (25 - v_km) / 20.0))::numeric
                 WHEN v_same_city THEN 0.5
                 ELSE 0 END;

  v_floor := coalesce(p_worker.minimum_salary, p_worker.expected_salary);
  v_top := CASE p_job.salary_type WHEN 'daily' THEN coalesce(p_job.salary_max, p_job.salary_min) * 26
                                  WHEN 'hourly' THEN coalesce(p_job.salary_max, p_job.salary_min) * 208
                                  WHEN 'negotiable' THEN NULL
                                  ELSE coalesce(p_job.salary_max, p_job.salary_min) END;
  IF v_floor IS NULL OR v_floor <= 0 OR v_top IS NULL OR v_top <= 0 THEN v_pay := 0.5; v_pay_code := 'unknown';
  ELSIF v_top >= v_floor THEN v_pay := 1; v_pay_code := 'fits';
  ELSIF v_top >= v_floor * 0.85 THEN v_pay := 0.5; v_pay_code := 'close';
  ELSE v_pay := 0; v_pay_code := 'low';
  END IF;

  IF coalesce(p_worker.experience_years, 0) >= coalesce(p_job.experience_required, 0) THEN v_exp := 1; v_exp_code := 'meets';
  ELSIF public.experience_band(p_worker.experience_years) = public.experience_band(p_job.experience_required) - 1 THEN v_exp := 0.5; v_exp_code := 'close';
  ELSE v_exp := 0; v_exp_code := 'low';
  END IF;

  v_job_age := extract(epoch FROM (pg_catalog.now() - coalesce(p_job.created_at, pg_catalog.now()))) / 86400.0;
  v_fresh_job := greatest(0, 1 - v_job_age / 30.0);
  v_fresh_wkr := greatest(0, 1 - extract(epoch FROM (pg_catalog.now() - coalesce(p_worker.updated_at, p_worker.created_at, pg_catalog.now()))) / (30 * 86400.0));

  RETURN QUERY SELECT
    pg_catalog.round(35 * v_skills + 15 * v_type + 20 * v_dist + 15 * v_pay + 10 * v_exp + 3 * v_fresh_job + 2 * v_fresh_wkr)::integer,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'skills', CASE WHEN v_n > 0 THEN pg_catalog.jsonb_build_object('matched', v_exact, 'near', v_near, 'of', v_n) END,
      'job_type', v_type_code,
      'distance_km', pg_catalog.round(v_km::numeric, 1),
      'preferred_location', CASE WHEN v_pref THEN true END,
      'same_city', CASE WHEN v_km IS NULL AND v_same_city THEN true END,
      'pay', v_pay_code,
      'experience', v_exp_code,
      'new', CASE WHEN v_job_age < 3 THEN true END));
END;
$$;

CREATE INDEX IF NOT EXISTS idx_worker_profiles_city_lower ON public.worker_profiles (pg_catalog.lower(pg_catalog.btrim(city))) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_worker_profiles_pref_locations ON public.worker_profiles USING gin (public.norm_texts(preferred_locations)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_jobs_open_city_lower ON public.jobs (pg_catalog.lower(pg_catalog.btrim(city))) WHERE status = 'open' AND deleted_at IS NULL;

-- Ranked jobs for a worker, same signature as before. Callers that show the reasons call match_score() for the page they
-- return, so this keeps the narrow result and older migrations that replace it can still be rerun.
-- Candidates: open jobs of an employer in good standing, within 100 km (bounding box), in the worker's city or in one of
-- their preferred locations, that the worker has not applied to (a withdrawn application does not count). A worker with
-- neither skills nor preferred job types, a rejected profile or a banned account gets nothing.
-- The anchor row (the worker, or the job) is read once into a one-row CTE and its values enter the prefilter as scalar
-- subselects. The planner turns those into constants, so the box, city and preferred-location tests can each use their
-- index and combine as a BitmapOr; a join filter against the anchor row would scan every candidate instead.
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

-- Ranked workers for an open job, the mirror of recommend_jobs. Nothing is returned for a job that is not open or whose
-- employer is not in good standing. Workers who already applied (withdrawn excepted), banned, deleted or rejected
-- workers, and workers with neither skills nor preferred job types are left out.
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
      -- OFFSET 0 keeps this a per-candidate primary-key lookup; flattened, the planner scans every user instead.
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

REVOKE EXECUTE ON FUNCTION public.norm_texts(text[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.job_family(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.experience_band(integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.match_tier(integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.match_score(public.jobs, public.worker_profiles) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recommend_jobs(text, integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recommend_workers(text, integer, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.norm_texts(text[]) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.job_family(text) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.experience_band(integer) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.match_tier(integer) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.match_score(public.jobs, public.worker_profiles) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.recommend_jobs(text, integer, integer) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.recommend_workers(text, integer, integer) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
DROP FUNCTION IF EXISTS public.recommend_workers(text, integer, integer);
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
                           AND public.employer_in_good_standing(j.employer_id)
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
REVOKE EXECUTE ON FUNCTION public.recommend_jobs(text, integer, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.recommend_jobs(text, integer, integer) TO localjobs_app;
  END IF;
END $$;
DROP INDEX IF EXISTS public.idx_jobs_open_city_lower;
DROP INDEX IF EXISTS public.idx_worker_profiles_pref_locations;
DROP INDEX IF EXISTS public.idx_worker_profiles_city_lower;
DROP FUNCTION IF EXISTS public.match_score(public.jobs, public.worker_profiles);
DROP FUNCTION IF EXISTS public.match_tier(integer);
DROP FUNCTION IF EXISTS public.experience_band(integer);
DROP FUNCTION IF EXISTS public.job_family(text);
DROP FUNCTION IF EXISTS public.norm_texts(text[]);
