-- migrate:up
-- A password as a second way to sign in, beside phone OTP, for people who cannot or will not wait for a code. An admin
-- can open an employer's account with a temporary one (assisted posting); the owner then picks their own.
-- Kept out of `users` so no query on users, now or later, can ever return a hash.
CREATE TABLE IF NOT EXISTS public.user_passwords (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  hash text NOT NULL,
  -- Set by an admin: the owner must replace it, and it stops working after a few days if they never do.
  temporary boolean NOT NULL DEFAULT false,
  set_at timestamptz NOT NULL DEFAULT now(),
  set_by text REFERENCES public.users(id) ON DELETE SET NULL,
  -- Wrong passwords in a row; reaching the limit locks password sign-in for a while (OTP still works).
  failures integer NOT NULL DEFAULT 0,
  locked_until timestamptz
);

-- migrate:down
DROP TABLE IF EXISTS public.user_passwords;
