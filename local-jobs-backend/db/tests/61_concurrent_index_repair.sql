-- 20261221110300 and 20261221110400 repair a concurrently built index that a failed build left INVALID or missing
-- (WAVE4-L2-review R1). Each case breaks the index, runs the repair file itself (\ir), and checks the result. As the owner,
-- rolled back. Marking an index invalid by hand is what a failed CREATE INDEX CONCURRENTLY leaves behind.

BEGIN;

CREATE TEMP TABLE repair_case (name text PRIMARY KEY, def text, oid_before oid);
INSERT INTO repair_case
SELECT n, pg_get_indexdef(to_regclass('public.' || n)), to_regclass('public.' || n)::oid
  FROM unnest(ARRAY['idx_jobs_flagged_queue', 'idx_job_alert_preferences_instant_active']) n;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM repair_case WHERE def IS NOT NULL) = 2, 'both indexes exist before the test';
END $$;

-- 1. Healthy: the repair changes nothing (same index, same oid).
\ir ../migrations/20261221110300_repair_flagged_jobs_index.sql
\ir ../migrations/20261221110400_repair_instant_alert_preferences_index.sql
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM repair_case WHERE to_regclass('public.' || name)::oid IS DISTINCT FROM oid_before),
    'a healthy index was rebuilt';
END $$;

-- 2. Invalid, as a failed concurrent build leaves it: rebuilt, valid, same definition.
UPDATE pg_index SET indisvalid = false WHERE indexrelid IN (SELECT oid_before FROM repair_case);
\ir ../migrations/20261221110300_repair_flagged_jobs_index.sql
\ir ../migrations/20261221110400_repair_instant_alert_preferences_index.sql
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM repair_case LOOP
    ASSERT (SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass('public.' || r.name)), r.name || ' is still invalid';
    ASSERT pg_get_indexdef(to_regclass('public.' || r.name)) = r.def, r.name || ' was rebuilt with a different definition';
    ASSERT to_regclass('public.' || r.name)::oid <> r.oid_before, r.name || ' was not rebuilt';
  END LOOP;
END $$;

-- 3. Missing: built again.
DROP INDEX public.idx_jobs_flagged_queue;
DROP INDEX public.idx_job_alert_preferences_instant_active;
\ir ../migrations/20261221110300_repair_flagged_jobs_index.sql
\ir ../migrations/20261221110400_repair_instant_alert_preferences_index.sql
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM repair_case LOOP
    ASSERT (SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass('public.' || r.name)), r.name || ' was not rebuilt';
    ASSERT pg_get_indexdef(to_regclass('public.' || r.name)) = r.def, r.name || ' has a different definition';
  END LOOP;
END $$;

-- 4. Every index in the schema is valid (the same check verify_migration.sh makes after a deploy).
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                      WHERE NOT i.indisvalid AND c.relnamespace = 'public'::regnamespace), 'an invalid index remains';
END $$;

ROLLBACK;
