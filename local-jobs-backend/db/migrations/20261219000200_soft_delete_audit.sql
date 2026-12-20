-- migrate:up

-- Soft delete and audit: stop losing history.
--
-- * Soft delete: `deleted_at` on users, jobs and both profile tables. The API
--   hides rows where deleted_at IS NOT NULL; nothing is physically removed.
-- * admin_logs gets a generic target (target_type, target_id), so every admin
--   action can be logged, not only actions on users and jobs.
-- * ON DELETE rules so that removing a user or job (rare now, but still possible
--   for the owner in SQL) keeps reviews, reports and the admin trail instead of
--   either failing or deleting them.
-- * DPDP consent record on users (CONTRACTS.md §6 A11).
-- * Retention functions for the two tables that grow without bound.
-- Rerunnable.

ALTER TABLE public.users             ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.jobs              ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.worker_profiles   ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.employer_profiles ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- Public reads filter on deleted_at IS NULL; keep the live set small to scan.
CREATE INDEX IF NOT EXISTS idx_jobs_live_status_created
  ON public.jobs (status, created_at DESC) WHERE deleted_at IS NULL;

-- A11: the server sets the timestamps; terms_version records which text was shown.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS terms_accepted_at  timestamptz,
  ADD COLUMN IF NOT EXISTS terms_version      text,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in    boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in_at timestamptz;

-- admin_logs: `ip` from the brief is the existing ip_address column (varchar(45)
-- fits IPv6); it is not renamed because the current code writes it.
ALTER TABLE public.admin_logs
  ADD COLUMN IF NOT EXISTS target_type text,
  ADD COLUMN IF NOT EXISTS target_id   text;

UPDATE public.admin_logs
   SET target_type = CASE WHEN target_job_id IS NOT NULL THEN 'job' ELSE 'user' END,
       target_id   = COALESCE(target_job_id, target_user_id)
 WHERE target_type IS NULL
   AND COALESCE(target_job_id, target_user_id) IS NOT NULL;

ALTER TABLE public.admin_logs ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.admin_logs ALTER COLUMN created_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_admin_logs_target ON public.admin_logs (target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_admin_logs_action ON public.admin_logs (action);

-- Re-create a single-column foreign key with a new ON DELETE rule. The legacy
-- constraint may carry any name, so it is found by column, not by name.
-- (several names are PostgREST embed hints used by the API).
CREATE OR REPLACE FUNCTION pg_temp.reset_fk(p_table text, p_col text, p_name text, p_ref text, p_on_delete text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
     WHERE con.conrelid = format('public.%I', p_table)::regclass
       AND con.contype = 'f'
       AND array_length(con.conkey, 1) = 1
       AND a.attname = p_col
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', p_table, c.conname);
  END LOOP;
  EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON DELETE %s',
                 p_table, p_name, p_col, p_ref, p_on_delete);
END $$;

-- Reviews belong to the people involved; the job/application they refer to is context.
SELECT pg_temp.reset_fk('reviews', 'reviewer_id',    'reviews_reviewer_id_fkey',    'users',        'CASCADE');
SELECT pg_temp.reset_fk('reviews', 'reviewee_id',    'reviews_reviewee_id_fkey',    'users',        'CASCADE');
SELECT pg_temp.reset_fk('reviews', 'job_id',         'reviews_job_id_fkey',         'jobs',         'SET NULL');
SELECT pg_temp.reset_fk('reviews', 'application_id', 'reviews_application_id_fkey', 'applications', 'SET NULL');

-- Reports are moderation evidence: they survive the accounts they mention.
SELECT pg_temp.reset_fk('reports', 'reporter_id',      'reports_reporter_id_fkey',      'users', 'SET NULL');
SELECT pg_temp.reset_fk('reports', 'reported_user_id', 'reports_reported_user_id_fkey', 'users', 'SET NULL');
SELECT pg_temp.reset_fk('reports', 'reported_job_id',  'reports_reported_job_id_fkey',  'jobs',  'SET NULL');
SELECT pg_temp.reset_fk('reports', 'resolved_by',      'reports_resolved_by_fkey',      'users', 'SET NULL');

-- The admin trail survives too; target_id keeps the id as text after the row is gone.
SELECT pg_temp.reset_fk('admin_logs', 'admin_id',       'admin_logs_admin_id_fkey',       'users', 'SET NULL');
SELECT pg_temp.reset_fk('admin_logs', 'target_user_id', 'admin_logs_target_user_id_fkey', 'users', 'SET NULL');
SELECT pg_temp.reset_fk('admin_logs', 'target_job_id',  'admin_logs_target_job_id_fkey',  'jobs',  'SET NULL');

-- "Who approved this" columns would otherwise block deleting an admin account.
SELECT pg_temp.reset_fk('worker_profiles',   'verified_by', 'worker_profiles_verified_by_fkey',   'users', 'SET NULL');
SELECT pg_temp.reset_fk('employer_profiles', 'verified_by', 'employer_profiles_verified_by_fkey', 'users', 'SET NULL');
SELECT pg_temp.reset_fk('jobs',              'approved_by', 'jobs_approved_by_fkey',              'users', 'SET NULL');
SELECT pg_temp.reset_fk('connections',       'approved_by', 'connections_approved_by_fkey',       'users', 'SET NULL');
SELECT pg_temp.reset_fk('connections',       'rejected_by', 'connections_rejected_by_fkey',       'users', 'SET NULL');

-- Retention. Called by the scheduled worker (plan §5 Phase 1, "Background jobs").
-- Returns the number of rows deleted. p_days must be at least 1 so a bad argument
-- cannot empty the table.
CREATE OR REPLACE FUNCTION public.purge_old_otps(p_days integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  n integer;
BEGIN
  IF p_days IS NULL OR p_days < 1 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR';
  END IF;
  DELETE FROM public.otp_verifications WHERE created_at < now() - make_interval(days => p_days);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

CREATE OR REPLACE FUNCTION public.purge_old_job_views(p_days integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  n integer;
BEGIN
  IF p_days IS NULL OR p_days < 1 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR';
  END IF;
  DELETE FROM public.job_views WHERE viewed_at < now() - make_interval(days => p_days);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

-- EXECUTE goes to the app role through db/ops/create_app_role.sql, not to everyone.
REVOKE EXECUTE ON FUNCTION public.purge_old_otps(integer)      FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.purge_old_job_views(integer) FROM PUBLIC;

-- migrate:down

DROP FUNCTION IF EXISTS public.purge_old_otps(integer), public.purge_old_job_views(integer);

-- Re-create a single-column foreign key with a new ON DELETE rule. The legacy
-- constraint may carry any name, so it is found by column, not by name.
-- (several names are PostgREST embed hints used by the API).
CREATE OR REPLACE FUNCTION pg_temp.reset_fk(p_table text, p_col text, p_name text, p_ref text, p_on_delete text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
     WHERE con.conrelid = format('public.%I', p_table)::regclass
       AND con.contype = 'f'
       AND array_length(con.conkey, 1) = 1
       AND a.attname = p_col
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', p_table, c.conname);
  END LOOP;
  EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON DELETE %s',
                 p_table, p_name, p_col, p_ref, p_on_delete);
END $$;

-- Back to the legacy rules: NO ACTION everywhere except the reviewer/reviewee cascade.
SELECT pg_temp.reset_fk('reviews', 'job_id',         'reviews_job_id_fkey',         'jobs',         'NO ACTION');
SELECT pg_temp.reset_fk('reviews', 'application_id', 'reviews_application_id_fkey', 'applications', 'NO ACTION');
SELECT pg_temp.reset_fk('reports', 'reporter_id',      'reports_reporter_id_fkey',      'users', 'NO ACTION');
SELECT pg_temp.reset_fk('reports', 'reported_user_id', 'reports_reported_user_id_fkey', 'users', 'NO ACTION');
SELECT pg_temp.reset_fk('reports', 'reported_job_id',  'reports_reported_job_id_fkey',  'jobs',  'NO ACTION');
SELECT pg_temp.reset_fk('reports', 'resolved_by',      'reports_resolved_by_fkey',      'users', 'NO ACTION');
SELECT pg_temp.reset_fk('admin_logs', 'admin_id',       'admin_logs_admin_id_fkey',       'users', 'NO ACTION');
SELECT pg_temp.reset_fk('admin_logs', 'target_user_id', 'admin_logs_target_user_id_fkey', 'users', 'NO ACTION');
SELECT pg_temp.reset_fk('admin_logs', 'target_job_id',  'admin_logs_target_job_id_fkey',  'jobs',  'NO ACTION');
SELECT pg_temp.reset_fk('worker_profiles',   'verified_by', 'worker_profiles_verified_by_fkey',   'users', 'NO ACTION');
SELECT pg_temp.reset_fk('employer_profiles', 'verified_by', 'employer_profiles_verified_by_fkey', 'users', 'NO ACTION');
SELECT pg_temp.reset_fk('jobs',              'approved_by', 'jobs_approved_by_fkey',              'users', 'NO ACTION');
SELECT pg_temp.reset_fk('connections',       'approved_by', 'connections_approved_by_fkey',       'users', 'NO ACTION');
SELECT pg_temp.reset_fk('connections',       'rejected_by', 'connections_rejected_by_fkey',       'users', 'NO ACTION');

DROP INDEX IF EXISTS public.idx_admin_logs_target, public.idx_admin_logs_action, public.idx_jobs_live_status_created;
ALTER TABLE public.admin_logs ALTER COLUMN created_at DROP NOT NULL;
ALTER TABLE public.admin_logs DROP COLUMN IF EXISTS target_type, DROP COLUMN IF EXISTS target_id;
ALTER TABLE public.users
  DROP COLUMN IF EXISTS terms_accepted_at,
  DROP COLUMN IF EXISTS terms_version,
  DROP COLUMN IF EXISTS whatsapp_opt_in,
  DROP COLUMN IF EXISTS whatsapp_opt_in_at,
  DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE public.jobs              DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE public.worker_profiles   DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE public.employer_profiles DROP COLUMN IF EXISTS deleted_at;
