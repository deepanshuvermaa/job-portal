-- migrate:up
-- QW-05: the same scoring as 20261220150000, with one cap. A job beyond the worker's travel distance, or of a different
-- trade with no matching skill, scores at most 69, so match_tier() calls it `close`, never `good`.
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
  v_score     integer;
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

  v_score := pg_catalog.round(35 * v_skills + 15 * v_type + 20 * v_dist + 15 * v_pay + 10 * v_exp + 3 * v_fresh_job + 2 * v_fresh_wkr)::integer;
  -- "Good" has to mean near and in the worker's trade (QW-05): a job beyond travel distance (no distance points, not the
  -- same city, not a preferred location), or of another trade with no skill in common, is at best a close match.
  IF (v_dist = 0 AND NOT v_same_city AND NOT v_pref) OR (v_type_code = 'different' AND v_exact + v_near = 0) THEN
    v_score := least(v_score, 69);
  END IF;

  RETURN QUERY SELECT
    v_score,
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

REVOKE EXECUTE ON FUNCTION public.match_score(public.jobs, public.worker_profiles) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.match_score(public.jobs, public.worker_profiles) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
-- The body from 20261220150000, unchanged.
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

REVOKE EXECUTE ON FUNCTION public.match_score(public.jobs, public.worker_profiles) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.match_score(public.jobs, public.worker_profiles) TO localjobs_app;
  END IF;
END $$;
