-- Erasure progress: the columns start empty, the attempt counter cannot go negative, and the
-- partial index covers exactly the accounts with a provider step still open.
-- Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role, anonymised_at) VALUES
  ('w-open', '+910000000811', 'worker', now()),
  ('w-done', '+910000000812', 'worker', now());

DO $$
BEGIN
  ASSERT (SELECT erasure_assets_deleted_at IS NULL AND erasure_auth_deleted_at IS NULL AND erasure_failures = 0 AND erasure_error IS NULL
            FROM public.users WHERE id = 'w-open'), 'progress should start empty';
  PERFORM pg_temp.expect_error($q$UPDATE public.users SET erasure_failures = -1 WHERE id = 'w-open'$q$, '23514');

  UPDATE public.users SET erasure_assets_deleted_at = now(), erasure_auth_deleted_at = now() WHERE id = 'w-done';
  ASSERT (SELECT count(*) FROM public.users WHERE anonymised_at IS NOT NULL
             AND (erasure_assets_deleted_at IS NULL OR erasure_auth_deleted_at IS NULL) AND id IN ('w-open', 'w-done')) = 1,
         'only the account with an open step is pending';
END $$;

ROLLBACK;
