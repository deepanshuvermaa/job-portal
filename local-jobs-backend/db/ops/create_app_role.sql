-- create_app_role.sql: the least-privilege role the API connects as.
--
-- Run as the database owner (the role that runs `dbmate up`), after migrations:
--   psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/ops/create_app_role.sql
--
-- Safe to run any number of times. Run it again after a deploy that adds tables
-- or functions; the default privileges at the end already cover objects the
-- owner creates later, so forgetting once does not break the app.
--
-- The role is created without a password on purpose: no secret lives in the repo.
-- The owner sets it once, from a password manager:
--   ALTER ROLE localjobs_app WITH LOGIN PASSWORD '<generated>';
-- and puts the matching URL in the API's DATABASE_URL.
--
-- What the app can do: read and write rows, use sequences, call functions.
-- What it cannot do: create, alter or drop anything; touch dbmate's bookkeeping
-- or the migration audit trail; rewrite the credit ledger or the admin log.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    CREATE ROLE localjobs_app NOLOGIN;
  END IF;
END $$;

-- A runaway query should fail fast instead of holding a pool connection.
ALTER ROLE localjobs_app SET statement_timeout = '10s';
ALTER ROLE localjobs_app SET idle_in_transaction_session_timeout = '30s';

-- PostgreSQL 15+ no longer lets PUBLIC create in `public`; say it anyway for
-- databases that were upgraded from older versions.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO localjobs_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO localjobs_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO localjobs_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO localjobs_app;

-- dbmate's bookkeeping is the owner's business.
DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    REVOKE ALL ON public.schema_migrations FROM localjobs_app;
  END IF;
END $$;

-- Append-only for the app: history is added to, never edited. On a database that has
-- no migrations yet these objects do not exist, and the default privileges below would
-- later give the app full DML on them. That is why the runbook runs this script again
-- after the first `dbmate up` (DEPLOY.md, step 5).
DO $$
BEGIN
  IF to_regclass('public.credit_ledger') IS NOT NULL THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON public.credit_ledger FROM localjobs_app;
  END IF;
  IF to_regclass('public.admin_logs') IS NOT NULL THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON public.admin_logs FROM localjobs_app;
  END IF;
  -- The migration audit trail is for the owner only.
  IF to_regnamespace('migration_audit') IS NOT NULL THEN
    REVOKE ALL ON SCHEMA migration_audit FROM localjobs_app;
  END IF;
END $$;

-- Objects the owner creates in later migrations get the same rights automatically.
-- (Functions still get EXECUTE for PUBLIC by PostgreSQL's global default; every
-- migration that creates a function revokes that explicitly.)
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO localjobs_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO localjobs_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO localjobs_app;
