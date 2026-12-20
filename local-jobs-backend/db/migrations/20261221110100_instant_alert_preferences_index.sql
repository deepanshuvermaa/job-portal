-- migrate:up transaction:false
-- #7: the job_published fan-out reads only active `instant` preferences. A partial index keeps that read to the
-- subscribers it needs, however many paused, daily or weekly rows there are. CONCURRENTLY, so posting and editing
-- alert preferences are not blocked while it builds.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_job_alert_preferences_instant_active
  ON public.job_alert_preferences (worker_id) WHERE is_active AND frequency = 'instant';

-- migrate:down transaction:false
DROP INDEX CONCURRENTLY IF EXISTS public.idx_job_alert_preferences_instant_active;
