-- Admin roles: the role vocabulary, cascade on user delete, and the erasure bookkeeping columns.
-- Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES
  ('adm-d', '+910000000411', 'admin'),
  ('w-e',   '+910000000412', 'worker');

DO $$
BEGIN
  INSERT INTO public.admin_roles (user_id, role) VALUES ('adm-d', 'moderator');
  PERFORM pg_temp.expect_error($q$INSERT INTO public.admin_roles (user_id, role) VALUES ('adm-d', 'support')$q$, '23505');
  PERFORM pg_temp.expect_error($q$UPDATE public.admin_roles SET role = 'owner' WHERE user_id = 'adm-d'$q$, '23514');
  PERFORM pg_temp.expect_error($q$INSERT INTO public.admin_roles (user_id, role) VALUES ('nobody', 'support')$q$, '23503');

  UPDATE public.users SET deletion_requested_at = now() - interval '31 days' WHERE id = 'w-e';
  ASSERT (SELECT anonymised_at IS NULL FROM public.users WHERE id = 'w-e'), 'anonymised_at should start empty';

  DELETE FROM public.users WHERE id = 'adm-d';
  ASSERT NOT EXISTS (SELECT 1 FROM public.admin_roles WHERE user_id = 'adm-d'), 'role outlived the account';
END $$;

ROLLBACK;
