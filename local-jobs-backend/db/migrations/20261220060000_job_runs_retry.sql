-- migrate:up
-- A failed period is retried (at most 3 attempts, 15 minutes apart) and a run stuck in `running`
-- for 2 hours (a crashed worker) is reclaimed, so one bad night cannot skip a monthly credit grant.
ALTER TABLE public.job_runs ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 1 CHECK (attempts >= 1);

-- migrate:down
ALTER TABLE public.job_runs DROP COLUMN IF EXISTS attempts;
