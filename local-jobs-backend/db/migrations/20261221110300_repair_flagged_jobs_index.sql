-- migrate:up
-- Repair for idx_jobs_flagged_queue (20261220240100, built CONCURRENTLY). A concurrent build that fails part way (a lock or
-- statement timeout, a killed pre-deploy, a deadlock) leaves the index INVALID, and the file's IF NOT EXISTS then skips it
-- on every retry: dbmate records the migration and the planner never uses the index (WAVE4-L2-review R1). This file runs
-- in a transaction after it: if the index is missing or invalid it is dropped and built again here, under a short
-- lock_timeout so a busy table fails the deploy fast instead of stalling requests. On a healthy database it does nothing.
-- The definition must stay identical to 20261220240100.
DO $$
DECLARE
  v_valid boolean;
BEGIN
  SET LOCAL lock_timeout = '5s';
  SELECT i.indisvalid INTO v_valid FROM pg_catalog.pg_index i WHERE i.indexrelid = pg_catalog.to_regclass('public.idx_jobs_flagged_queue');
  IF v_valid IS DISTINCT FROM true THEN
    RAISE NOTICE 'idx_jobs_flagged_queue is %; rebuilding it', CASE WHEN v_valid IS NULL THEN 'missing' ELSE 'invalid' END;
    DROP INDEX IF EXISTS public.idx_jobs_flagged_queue;
    CREATE INDEX idx_jobs_flagged_queue ON public.jobs (created_at)
      WHERE deleted_at IS NULL AND (status = 'draft' OR (status = 'open' AND cardinality(moderation_reasons) > 0));
  END IF;
END $$;

-- migrate:down
-- Nothing to undo: the index belongs to 20261220240100.
