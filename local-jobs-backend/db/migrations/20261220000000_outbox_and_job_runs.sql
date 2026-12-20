-- migrate:up
-- Wave 2 shared foundations (docs/WAVE2_DESIGN.md §0–§1).

-- A notification is enqueued in the same transaction as the change that causes it. The worker's
-- dispatcher delivers it (WhatsApp, push, SMS fallback) with retries and writes the in-app row.
CREATE TABLE IF NOT EXISTS public.notification_outbox (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  template        text NOT NULL,
  params          jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Same (user, template, dedupe_key) is enqueued once, e.g. one T-2h reminder per interview.
  dedupe_key      text,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts        integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS notification_outbox_dedupe
  ON public.notification_outbox (user_id, template, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS notification_outbox_due
  ON public.notification_outbox (next_attempt_at) WHERE status = 'pending';

-- Scheduled jobs claim (job_name, period_key) with an insert before running, so each period runs
-- once even with several worker instances.
CREATE TABLE IF NOT EXISTS public.job_runs (
  job_name    text NOT NULL,
  period_key  text NOT NULL,
  status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed')),
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  error       text,
  PRIMARY KEY (job_name, period_key)
);

-- migrate:down
DROP TABLE IF EXISTS public.job_runs;
DROP TABLE IF EXISTS public.notification_outbox;
