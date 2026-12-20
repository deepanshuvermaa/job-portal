-- migrate:up
-- W2-D: admin roles, and the bookkeeping the account-erasure workflow needs.

-- `users.role = 'admin'` says who may enter the console; this table says what they may do there.
-- The role-to-permission map lives in code (modules/admin/permissions.ts) so it is reviewed as code.
CREATE TABLE IF NOT EXISTS public.admin_roles (
  user_id    text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('super_admin', 'moderator', 'support')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Existing admins keep full access; new admins are given a narrower role by the owner in SQL.
INSERT INTO public.admin_roles (user_id, role)
SELECT id, 'super_admin' FROM public.users WHERE role = 'admin'
ON CONFLICT (user_id) DO NOTHING;

-- deletion_requested_at starts the 30-day clock; anonymised_at marks the finished erasure so the
-- job never touches a row twice. deleted_at alone is not enough: it is also set by admin bans of
-- abusive accounts that the owner may want to keep for evidence.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS deletion_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS anonymised_at         timestamptz;

CREATE INDEX IF NOT EXISTS idx_users_pending_erasure
  ON public.users (deletion_requested_at) WHERE deletion_requested_at IS NOT NULL AND anonymised_at IS NULL;

-- Admin queues and the audit viewer page by age and by target.
CREATE INDEX IF NOT EXISTS idx_admin_logs_created ON public.admin_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_open_created ON public.reports (created_at) WHERE status IN ('pending', 'investigating');

-- migrate:down
DROP INDEX IF EXISTS public.idx_reports_open_created;
DROP INDEX IF EXISTS public.idx_admin_logs_created;
DROP INDEX IF EXISTS public.idx_users_pending_erasure;
ALTER TABLE public.users DROP COLUMN IF EXISTS anonymised_at, DROP COLUMN IF EXISTS deletion_requested_at;
DROP TABLE IF EXISTS public.admin_roles;
