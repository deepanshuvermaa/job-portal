-- migrate:up
-- #15: a counter carried in every app token. Refresh refuses a token whose counter is behind, so logging out,
-- deleting the account, a ban and an admin removal end every session on every device (access tokens live out
-- their 15 minutes).
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0;

-- Done in the database so every path that deletes or bans (self-service, admin, erasure, scripts) revokes,
-- without each service having to remember.
CREATE OR REPLACE FUNCTION public.users_revoke_sessions_on_ban_or_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
     OR (OLD.banned_at IS NULL AND NEW.banned_at IS NOT NULL) THEN
    NEW.token_version := OLD.token_version + 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_revoke_sessions ON public.users;
CREATE TRIGGER users_revoke_sessions
  BEFORE UPDATE OF deleted_at, banned_at ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.users_revoke_sessions_on_ban_or_delete();

-- Firing a trigger checks no EXECUTE privilege, so the app role needs no grant (as for the other trigger functions).
REVOKE EXECUTE ON FUNCTION public.users_revoke_sessions_on_ban_or_delete() FROM PUBLIC;

-- migrate:down
-- The column stays (WAVE4-L2-review R6): dropping it and coming back up would reset every version to 0 and make
-- refresh tokens from before a logout or ban valid again. With the trigger gone, the old code ignores the column.
DROP TRIGGER IF EXISTS users_revoke_sessions ON public.users;
DROP FUNCTION IF EXISTS public.users_revoke_sessions_on_ban_or_delete();
