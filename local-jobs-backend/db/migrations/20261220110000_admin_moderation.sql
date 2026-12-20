-- migrate:up
-- Admin moderation (CONTRACTS A22): why a job was held or rejected, why a profile was rejected, the
-- employer-standing rule the feed uses, and a review rating that ignores hidden reviews.

ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS moderation_reasons text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS moderation_phrases text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS rejection_reason text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS rejection_note text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS rejected_at timestamptz;

-- `rejection_reason` on the profiles stays the admin's free-text note; the preset is a stable code the
-- user's own language is rendered from.
ALTER TABLE public.worker_profiles ADD COLUMN IF NOT EXISTS rejection_code text;
ALTER TABLE public.employer_profiles ADD COLUMN IF NOT EXISTS rejection_code text;

-- A banned, removed or rejected employer's jobs stay in the table but out of every worker-facing read,
-- so lifting the ban or the rejection brings them back without a data repair.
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

-- The rating counts visible reviews only and follows every change to them (CONTRACTS A22).
CREATE OR REPLACE FUNCTION public.refresh_review_stats(p_reviewee_id text)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_avg numeric(3,2);
  v_count integer;
BEGIN
  SELECT coalesce(AVG(r.rating), 0)::numeric(3,2), COUNT(*)::integer
    INTO v_avg, v_count
    FROM public.reviews r
   WHERE r.reviewee_id = p_reviewee_id AND r.is_visible IS NOT FALSE;
  UPDATE public.worker_profiles SET average_rating = v_avg, total_ratings = v_count WHERE user_id = p_reviewee_id;
  UPDATE public.employer_profiles SET average_rating = v_avg, total_ratings = v_count WHERE user_id = p_reviewee_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_average_rating()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP <> 'DELETE' THEN
    PERFORM public.refresh_review_stats(NEW.reviewee_id);
  END IF;
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND NEW.reviewee_id IS DISTINCT FROM OLD.reviewee_id) THEN
    PERFORM public.refresh_review_stats(OLD.reviewee_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS update_rating_on_review ON public.reviews;
CREATE TRIGGER update_rating_on_review AFTER INSERT OR DELETE OR UPDATE OF is_visible, rating, reviewee_id ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.update_average_rating();

-- Ratings already stored counted hidden reviews; recompute every reviewed profile once.
SELECT public.refresh_review_stats(reviewee_id) FROM (SELECT DISTINCT reviewee_id FROM public.reviews) r;

REVOKE EXECUTE ON FUNCTION public.employer_in_good_standing(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.refresh_review_stats(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recommend_jobs(text, integer, integer) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.employer_in_good_standing(text) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.refresh_review_stats(text) TO localjobs_app;
    GRANT EXECUTE ON FUNCTION public.recommend_jobs(text, integer, integer) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
DROP TRIGGER IF EXISTS update_rating_on_review ON public.reviews;
CREATE OR REPLACE FUNCTION public.update_average_rating()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = NEW.reviewee_id;

  IF v_role = 'worker' THEN
    UPDATE public.worker_profiles
       SET total_ratings  = COALESCE(total_ratings, 0) + 1,
           average_rating = (SELECT AVG(r.rating)::numeric(3,2) FROM public.reviews r WHERE r.reviewee_id = NEW.reviewee_id)
     WHERE user_id = NEW.reviewee_id;
  ELSIF v_role = 'employer' THEN
    UPDATE public.employer_profiles
       SET total_ratings  = COALESCE(total_ratings, 0) + 1,
           average_rating = (SELECT AVG(r.rating)::numeric(3,2) FROM public.reviews r WHERE r.reviewee_id = NEW.reviewee_id)
     WHERE user_id = NEW.reviewee_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER update_rating_on_review AFTER INSERT ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.update_average_rating();
DROP FUNCTION IF EXISTS public.refresh_review_stats(text);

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

DROP FUNCTION IF EXISTS public.employer_in_good_standing(text);

ALTER TABLE public.employer_profiles DROP COLUMN IF EXISTS rejection_code;
ALTER TABLE public.worker_profiles DROP COLUMN IF EXISTS rejection_code;
ALTER TABLE public.jobs DROP COLUMN IF EXISTS rejected_at;
ALTER TABLE public.jobs DROP COLUMN IF EXISTS rejection_note;
ALTER TABLE public.jobs DROP COLUMN IF EXISTS rejection_reason;
ALTER TABLE public.jobs DROP COLUMN IF EXISTS moderation_phrases;
ALTER TABLE public.jobs DROP COLUMN IF EXISTS moderation_reasons;
