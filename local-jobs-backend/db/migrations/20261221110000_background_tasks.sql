-- migrate:up
-- Background tasks (wave 4, #7 and #16): work a request must not do inline is written here in the request's own
-- transaction and run later by the worker (src/platform/tasks). `kind` picks the handler; `payload` is its input.
--
-- A runner leases a batch by setting run_after to the lease end and a fresh lease_token. Only the holder of the
-- current token may record the outcome, so a runner that outlived its lease cannot overwrite a newer result.
-- A task is done (processed_at), dead after its last attempt (failed_at), or pending.
CREATE TABLE IF NOT EXISTS public.background_tasks (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind         text        NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{0,63}$'),
  payload      jsonb       NOT NULL DEFAULT '{}'::jsonb,
  -- The same (kind, dedupe_key) is enqueued once, e.g. one OCR run per document.
  dedupe_key   text,
  run_after    timestamptz NOT NULL DEFAULT now(),
  attempts     integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  lease_token  uuid,
  last_error   text,
  processed_at timestamptz,
  failed_at    timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (processed_at IS NULL OR failed_at IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS background_tasks_dedupe
  ON public.background_tasks (kind, dedupe_key) WHERE dedupe_key IS NOT NULL;
-- The runner's claim: pending tasks in due order.
CREATE INDEX IF NOT EXISTS background_tasks_pending
  ON public.background_tasks (run_after) WHERE processed_at IS NULL AND failed_at IS NULL;

-- migrate:down
DROP TABLE IF EXISTS public.background_tasks;
