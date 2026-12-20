-- migrate:up
-- W2-E3: account erasure also removes the person's files (Cloudinary) and their login (Firebase Auth).
-- Both are calls to a provider that can fail after the database commit, so each step records that it
-- finished. A failed step is retried by the next run of process-deletions; a finished step is never
-- repeated, and the row is never anonymised twice (anonymised_at stays the marker for that).
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS erasure_assets_deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS erasure_auth_deleted_at   timestamptz,
  ADD COLUMN IF NOT EXISTS erasure_failures          integer NOT NULL DEFAULT 0 CHECK (erasure_failures >= 0),
  ADD COLUMN IF NOT EXISTS erasure_error             text;

-- erasure_failures counts failed provider calls, so a stubborn account is retried after the others.
-- Accounts anonymised before this migration have both steps open, which is right: their files and
-- Firebase users were never removed.
CREATE INDEX IF NOT EXISTS idx_users_pending_external_erasure
  ON public.users (anonymised_at)
  WHERE anonymised_at IS NOT NULL AND (erasure_assets_deleted_at IS NULL OR erasure_auth_deleted_at IS NULL);

-- migrate:down
DROP INDEX IF EXISTS public.idx_users_pending_external_erasure;
ALTER TABLE public.users
  DROP COLUMN IF EXISTS erasure_error,
  DROP COLUMN IF EXISTS erasure_failures,
  DROP COLUMN IF EXISTS erasure_auth_deleted_at,
  DROP COLUMN IF EXISTS erasure_assets_deleted_at;
