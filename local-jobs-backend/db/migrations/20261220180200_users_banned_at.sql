-- migrate:up
-- A ban is recorded apart from is_active (RV-04). is_active is also switched off by a self-deletion and switched back
-- on when the person restores the account by signing in, so on its own it cannot say "banned". banned_at is set by an
-- admin ban and cleared by an unban; restoreAccount() never reactivates an account that has it.
-- No backfill: before this change an admin could not ban an account in its deletion grace period at all, and a banned
-- account cannot request deletion, so no row exists where is_active = false would have to be read as a ban to protect a
-- restore. Existing bans (is_active = false, not deleted) are still refused by is_active, and an unban clears banned_at
-- (a no-op for them) and reactivates as before.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS banned_at timestamptz;

-- migrate:down
ALTER TABLE public.users DROP COLUMN IF EXISTS banned_at;
