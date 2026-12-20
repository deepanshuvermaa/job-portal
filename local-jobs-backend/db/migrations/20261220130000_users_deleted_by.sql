-- migrate:up
-- W-03 / A-16: a person who deleted their own account may sign back in during the 30-day grace period and
-- cancel the erasure, but an account an admin removed must stay removed. Both used to look the same
-- (deleted_at + deletion_requested_at), so the one who did it is recorded. Rows from before this column
-- stay NULL and are treated as admin removals, the safe side.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS deleted_by text;
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_deleted_by_check;
ALTER TABLE public.users ADD CONSTRAINT users_deleted_by_check CHECK (deleted_by IN ('self', 'admin'));

-- migrate:down
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_deleted_by_check;
ALTER TABLE public.users DROP COLUMN IF EXISTS deleted_by;
