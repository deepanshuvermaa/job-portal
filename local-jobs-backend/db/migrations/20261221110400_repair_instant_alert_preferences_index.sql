-- migrate:up
-- Repair for idx_job_alert_preferences_instant_active (20261221110100, built CONCURRENTLY); see 20261221110300 for why.
-- If the index is missing or INVALID it is dropped and built again in this transaction under a short lock_timeout;
-- otherwise nothing happens. The definition must stay identical to 20261221110100.
DO $$
DECLARE
  v_valid boolean;
BEGIN
  SET LOCAL lock_timeout = '5s';
  SELECT i.indisvalid INTO v_valid FROM pg_catalog.pg_index i WHERE i.indexrelid = pg_catalog.to_regclass('public.idx_job_alert_preferences_instant_active');
  IF v_valid IS DISTINCT FROM true THEN
    RAISE NOTICE 'idx_job_alert_preferences_instant_active is %; rebuilding it', CASE WHEN v_valid IS NULL THEN 'missing' ELSE 'invalid' END;
    DROP INDEX IF EXISTS public.idx_job_alert_preferences_instant_active;
    CREATE INDEX idx_job_alert_preferences_instant_active
      ON public.job_alert_preferences (worker_id) WHERE is_active AND frequency = 'instant';
  END IF;
END $$;

-- migrate:down
-- Nothing to undo: the index belongs to 20261221110100.
