-- migrate:up
-- GET /api/public/jobs?keyword matches title, description and required skills with ILIKE '%term%'
-- (modules/public/repository.ts). Title is indexed in 20261219000400; this adds the other two, so a
-- leading-wildcard ILIKE is served by pg_trgm GIN indexes instead of a sequential scan.
-- array_to_string() is only STABLE and cannot appear in an index, so skills go through an IMMUTABLE
-- wrapper that the query calls too (the expression must match for the index to be used).
CREATE OR REPLACE FUNCTION public.skills_text(skills text[]) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT array_to_string(skills, ' ') $$;
REVOKE EXECUTE ON FUNCTION public.skills_text(text[]) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.skills_text(text[]) TO localjobs_app;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_jobs_description_trgm
  ON public.jobs USING gin (description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_jobs_skills_text_trgm
  ON public.jobs USING gin (public.skills_text(required_skills) gin_trgm_ops);

-- migrate:down
DROP INDEX IF EXISTS public.idx_jobs_skills_text_trgm;
DROP INDEX IF EXISTS public.idx_jobs_description_trgm;
DROP FUNCTION IF EXISTS public.skills_text(text[]);
