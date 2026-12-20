-- #15 token_version: deleting or banning bumps it; restoring, unbanning and other edits do not. Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES ('tv-w1', '+910000000961', 'worker');

DO $$
DECLARE v integer;
BEGIN
  ASSERT (SELECT token_version FROM public.users WHERE id = 'tv-w1') = 0, 'starts at 0';
  UPDATE public.users SET is_verified = true WHERE id = 'tv-w1';
  ASSERT (SELECT token_version FROM public.users WHERE id = 'tv-w1') = 0, 'an ordinary edit keeps it';
  UPDATE public.users SET banned_at = now(), is_active = false WHERE id = 'tv-w1';
  ASSERT (SELECT token_version FROM public.users WHERE id = 'tv-w1') = 1, 'a ban bumps it';
  UPDATE public.users SET banned_at = now() WHERE id = 'tv-w1';
  ASSERT (SELECT token_version FROM public.users WHERE id = 'tv-w1') = 1, 're-stamping a ban does not';
  UPDATE public.users SET banned_at = NULL, is_active = true WHERE id = 'tv-w1';
  ASSERT (SELECT token_version FROM public.users WHERE id = 'tv-w1') = 1, 'unbanning does not';
  UPDATE public.users SET deleted_at = now() WHERE id = 'tv-w1';
  ASSERT (SELECT token_version FROM public.users WHERE id = 'tv-w1') = 2, 'deleting bumps it';
  UPDATE public.users SET deleted_at = NULL WHERE id = 'tv-w1';
  ASSERT (SELECT token_version FROM public.users WHERE id = 'tv-w1') = 2, 'restoring does not';
  UPDATE public.users SET token_version = token_version + 1 WHERE id = 'tv-w1';
  ASSERT (SELECT token_version FROM public.users WHERE id = 'tv-w1') = 3, 'logout bumps it directly';
END $$;

ROLLBACK;
