-- The shape A14 promises: plain PostgreSQL, one extension, no RLS, and an app role
-- that can do DML and call functions but cannot change the schema.

DO $$
DECLARE
  n integer;
  r record;
BEGIN
  -- RLS with no policies would hide every row from localjobs_app.
  SELECT count(*) INTO n
    FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity;
  ASSERT n = 0, format('%s public tables have row level security enabled', n);

  SELECT count(*) INTO n FROM pg_extension WHERE extname NOT IN ('plpgsql', 'pg_trgm');
  ASSERT n = 0, 'an extension other than pg_trgm is installed';

  -- No function of ours is executable by PUBLIC (extension functions are pg_trgm's own).
  FOR r IN
    SELECT p.oid, p.oid::regprocedure AS fn
      FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
     WHERE s.nspname = 'public'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    ASSERT NOT EXISTS (
      SELECT 1 FROM pg_proc p, aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid = r.oid AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'),
      format('PUBLIC can execute %s', r.fn);
    ASSERT has_function_privilege('localjobs_app', r.oid, 'EXECUTE'),
      format('localjobs_app cannot execute %s', r.fn);
  END LOOP;

  -- DML on every application table...
  FOR r IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'
  LOOP
    ASSERT has_table_privilege('localjobs_app', format('public.%I', r.tablename), 'SELECT, INSERT'),
      format('localjobs_app cannot read/insert %s', r.tablename);
  END LOOP;

  -- ...except where history must not be rewritten, and dbmate's own table.
  ASSERT NOT has_table_privilege('localjobs_app', 'public.credit_ledger', 'UPDATE');
  ASSERT NOT has_table_privilege('localjobs_app', 'public.credit_ledger', 'DELETE');
  ASSERT NOT has_table_privilege('localjobs_app', 'public.admin_logs', 'UPDATE');
  ASSERT NOT has_table_privilege('localjobs_app', 'public.admin_logs', 'DELETE');
  ASSERT NOT has_table_privilege('localjobs_app', 'public.schema_migrations', 'SELECT');
  ASSERT has_table_privilege('localjobs_app', 'public.jobs', 'UPDATE, DELETE');

  ASSERT NOT has_schema_privilege('localjobs_app', 'public', 'CREATE'), 'app role can create objects';
  ASSERT NOT has_schema_privilege('localjobs_app', 'migration_audit', 'USAGE'), 'app role can see the audit schema';

  SELECT count(*) INTO n FROM pg_roles
   WHERE rolname = 'localjobs_app' AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls);
  ASSERT n = 0, 'app role has elevated attributes';

  ASSERT EXISTS (
    SELECT 1 FROM pg_db_role_setting s JOIN pg_roles rl ON rl.oid = s.setrole
     WHERE rl.rolname = 'localjobs_app' AND 'statement_timeout=10s' = ANY (s.setconfig)),
    'statement_timeout is not set on the app role';
END $$;

-- Columns the API contract depends on (CONTRACTS.md §3, §6 A2, A11).
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg(req.t || '.' || req.c, ', ') INTO missing
    FROM (VALUES
      ('users', 'terms_accepted_at'), ('users', 'terms_version'), ('users', 'whatsapp_opt_in'),
      ('users', 'whatsapp_opt_in_at'), ('users', 'deleted_at'),
      ('worker_profiles', 'contact_phone'), ('worker_profiles', 'joining_days'),
      ('worker_profiles', 'minimum_salary'), ('worker_profiles', 'aadhaar_last4'), ('worker_profiles', 'deleted_at'),
      ('employer_profiles', 'company_logo_url'), ('employer_profiles', 'visiting_card_url'),
      ('employer_profiles', 'contact_phone'), ('employer_profiles', 'deleted_at'),
      ('jobs', 'role'), ('jobs', 'incentives'), ('jobs', 'working_days'), ('jobs', 'perks'),
      ('jobs', 'min_age'), ('jobs', 'max_age'), ('jobs', 'qualification'), ('jobs', 'gender_preference'),
      ('jobs', 'contact_person'), ('jobs', 'interview_location'), ('jobs', 'department'), ('jobs', 'deleted_at'),
      ('subscriptions', 'started_at'), ('subscriptions', 'razorpay_order_id'),
      ('credit_transactions', 'plan'), ('notifications', 'data'),
      ('admin_logs', 'target_type'), ('admin_logs', 'target_id')
    ) AS req(t, c)
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = req.t AND column_name = req.c);
  ASSERT missing IS NULL, 'missing columns: ' || missing;

  ASSERT (SELECT is_nullable = 'NO' AND column_default = 'false'
            FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'whatsapp_opt_in'),
    'users.whatsapp_opt_in must be NOT NULL DEFAULT false';
END $$;

-- Money records outlive accounts; activity records follow them.
DO $$
BEGIN
  ASSERT (SELECT confdeltype FROM pg_constraint WHERE conname = 'credit_transactions_employer_id_fkey') = 'r';
  ASSERT (SELECT confdeltype FROM pg_constraint WHERE conname = 'subscriptions_employer_id_fkey') = 'r';
  ASSERT (SELECT confdeltype FROM pg_constraint WHERE conname = 'credit_ledger_employer_id_fkey') = 'r';
  ASSERT (SELECT confdeltype FROM pg_constraint WHERE conname = 'credits_employer_id_fkey') = 'c';
  ASSERT (SELECT confdeltype FROM pg_constraint WHERE conname = 'reports_reporter_id_fkey') = 'n';
  ASSERT (SELECT confdeltype FROM pg_constraint WHERE conname = 'admin_logs_admin_id_fkey') = 'n';
  ASSERT (SELECT confdeltype FROM pg_constraint WHERE conname = 'reviews_job_id_fkey') = 'n';
END $$;

-- The app role cannot change the schema.
BEGIN;
SET LOCAL ROLE localjobs_app;
SELECT pg_temp.expect_error('CREATE TABLE public.not_allowed (id int)', '42501');
SELECT pg_temp.expect_error('ALTER TABLE public.users ADD COLUMN not_allowed int', '42501');
SELECT pg_temp.expect_error('DROP TABLE public.testimonials', '42501');
SELECT pg_temp.expect_error('TRUNCATE public.credit_ledger', '42501');
SELECT pg_temp.expect_error('CREATE FUNCTION public.not_allowed() RETURNS int LANGUAGE sql AS ''select 1''', '42501');
SELECT pg_temp.expect_error('SELECT * FROM migration_audit.normalized_values', '42501');
ROLLBACK;
