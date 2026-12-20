-- migrate:up transaction:false
-- "Jobs to check" (admin/queues.repository.ts, FLAGGED_JOBS): live jobs that are still drafts or are open with moderation
-- reasons, oldest first. Almost every job is neither, so a partial index keeps the queue and its count off the whole table.
-- The predicate repeats the query's text exactly so the planner can prove the match.
-- CONCURRENTLY, in its own non-transactional file with a single statement (WAVE3-S2 rule for big tables; a second
-- statement would make the driver run both in one implicit transaction). IF NOT EXISTS skips an invalid leftover from an
-- interrupted build: after deploy check `SELECT indisvalid FROM pg_index WHERE indexrelid = 'public.idx_jobs_flagged_queue'::regclass`
-- and DROP INDEX + rerun if it is false.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_jobs_flagged_queue ON public.jobs (created_at)
  WHERE deleted_at IS NULL AND (status = 'draft' OR (status = 'open' AND cardinality(moderation_reasons) > 0));

-- migrate:down
DROP INDEX IF EXISTS public.idx_jobs_flagged_queue;
