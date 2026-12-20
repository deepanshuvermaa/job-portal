-- migrate:up

-- Constraints: make the data obey the canonical vocabularies (CONTRACTS.md §2),
-- then let the database enforce them.
--
-- Normalize first, constrain second. Every row this migration changes or deletes
-- is copied to the `migration_audit` schema first, so the owner can review what
-- moved after the cutover (db/ops/MIGRATE_FROM_SUPABASE.md, "Review").
--
-- Foreign keys on the Phase 1 tables are added NOT VALID and then validated. If
-- the restored data has orphan rows, validation is skipped with a WARNING: new
-- rows are still checked, and the orphan counts land in migration_audit.orphans.
--
-- Rerunnable: a second run finds nothing to normalize and re-creates the same
-- constraints. It stops (changing nothing) only if Razorpay ids are duplicated,
-- because choosing which payment wins is a money decision for a person.

CREATE SCHEMA IF NOT EXISTS migration_audit;
REVOKE ALL ON SCHEMA migration_audit FROM PUBLIC;
COMMENT ON SCHEMA migration_audit IS
  'Rows changed or removed by data-normalizing migrations, and owner approvals for gated ones. Not used by the app.';

CREATE TABLE IF NOT EXISTS migration_audit.normalized_values (
  id          bigserial PRIMARY KEY,
  migration   text        NOT NULL,
  table_name  text        NOT NULL,
  row_id      text        NOT NULL,
  column_name text        NOT NULL,
  old_value   text,
  new_value   text,
  logged_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS migration_audit.removed_rows (
  id         bigserial PRIMARY KEY,
  migration  text        NOT NULL,
  table_name text        NOT NULL,
  reason     text        NOT NULL,
  row_data   jsonb       NOT NULL,
  logged_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS migration_audit.orphans (
  id              bigserial PRIMARY KEY,
  migration       text        NOT NULL,
  constraint_name text        NOT NULL,
  orphan_count    bigint      NOT NULL,
  logged_at       timestamptz NOT NULL DEFAULT now()
);

-- Set `col` to `new_value` on rows matching `where_sql`, logging the old value.
CREATE OR REPLACE FUNCTION pg_temp.normalize(p_table text, p_col text, p_where text, p_new text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  n bigint;
BEGIN
  EXECUTE format(
    $sql$
    WITH src AS (
      SELECT id, %2$I AS old_value FROM public.%1$I WHERE %4$s FOR UPDATE
    ), upd AS (
      UPDATE public.%1$I t SET %2$I = %3$L FROM src WHERE t.id = src.id
      RETURNING t.id::text AS row_id, src.old_value::text AS old_value
    )
    INSERT INTO migration_audit.normalized_values (migration, table_name, row_id, column_name, old_value, new_value)
    SELECT 'constraints', %1$L, row_id, %2$L, old_value, %3$L FROM upd
    $sql$, p_table, p_col, p_new, p_where);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN
    RAISE NOTICE 'constraints: %.% set to % on % row(s)', p_table, p_col, p_new, n;
  END IF;
END $$;

-- Drop every single-column CHECK on `col` (whatever it was named in production),
-- then add the canonical one. This is what makes the migration rerunnable.
CREATE OR REPLACE FUNCTION pg_temp.replace_check(p_table text, p_col text, p_name text, p_expr text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
     WHERE con.conrelid = format('public.%I', p_table)::regclass
       AND con.contype = 'c'
       AND array_length(con.conkey, 1) = 1
       AND a.attname = p_col
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', p_table, c.conname);
  END LOOP;
  EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s)', p_table, p_name, p_expr);
END $$;

-- Add a foreign key unless one with that name exists, then try to validate it.
CREATE OR REPLACE FUNCTION pg_temp.add_fk(p_table text, p_name text, p_def text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_validated boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = format('public.%I', p_table)::regclass AND conname = p_name) THEN
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I %s NOT VALID', p_table, p_name, p_def);
  END IF;

  SELECT convalidated INTO v_validated FROM pg_constraint
   WHERE conrelid = format('public.%I', p_table)::regclass AND conname = p_name;
  IF v_validated THEN
    RETURN;
  END IF;

  BEGIN
    EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', p_table, p_name);
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE WARNING 'constraints: % has orphan rows; left NOT VALID (new rows are still checked). See migration_audit.orphans.', p_name;
    INSERT INTO migration_audit.orphans (migration, constraint_name, orphan_count)
    VALUES ('constraints', p_name, -1);
  END;
END $$;

-- 1. Vocabularies --------------------------------------------------------------

-- Admin approval writes 'approved'; one read path still looked for 'verified'.
SELECT pg_temp.normalize('worker_profiles', 'verification_status', $$verification_status = 'verified'$$, 'approved');
SELECT pg_temp.normalize('worker_profiles', 'verification_status',
  $$verification_status IS NULL OR verification_status NOT IN ('pending', 'approved', 'rejected')$$, 'pending');
SELECT pg_temp.normalize('employer_profiles', 'verification_status', $$verification_status = 'verified'$$, 'approved');
SELECT pg_temp.normalize('employer_profiles', 'verification_status',
  $$verification_status IS NULL OR verification_status NOT IN ('pending', 'approved', 'rejected')$$, 'pending');

-- Legacy job statuses from the URGENT_FIX/FIX_JOB_STATUS era. Anything unknown goes
-- back to draft (hidden until an admin looks), never to open.
SELECT pg_temp.normalize('jobs', 'status', $$status = 'pending'$$, 'draft');
SELECT pg_temp.normalize('jobs', 'status', $$status IN ('active', 'approved')$$, 'open');
SELECT pg_temp.normalize('jobs', 'status', $$status = 'rejected'$$, 'cancelled');
SELECT pg_temp.normalize('jobs', 'status', $$status = 'expired'$$, 'closed');
SELECT pg_temp.normalize('jobs', 'status',
  $$status IS NULL OR status NOT IN ('draft', 'open', 'closed', 'filled', 'cancelled')$$, 'draft');

SELECT pg_temp.normalize('applications', 'status',
  $$status IS NULL OR status NOT IN ('pending', 'shortlisted', 'hired', 'rejected', 'withdrawn')$$, 'pending');

SELECT pg_temp.normalize('connections', 'status',
  $$status IS NULL OR status NOT IN ('pending', 'approved', 'rejected')$$, 'pending');

-- An unknown payment status must never turn into credits by itself: 'failed' can
-- only become 'completed' through apply_payment with a verified Razorpay payment.
SELECT pg_temp.normalize('credit_transactions', 'status', $$status IS NULL$$, 'pending');
SELECT pg_temp.normalize('credit_transactions', 'status',
  $$status NOT IN ('pending', 'completed', 'failed')$$, 'failed');

SELECT pg_temp.normalize('subscriptions', 'status',
  $$status IS NULL OR status NOT IN ('pending', 'active', 'cancelled', 'expired')$$, 'expired');

-- The frontend reads 'upcoming'/'confirmed' as synonyms of 'scheduled'.
SELECT pg_temp.normalize('scheduled_interviews', 'status',
  $$status IS NULL OR status IN ('upcoming', 'confirmed')$$, 'scheduled');
SELECT pg_temp.normalize('scheduled_interviews', 'status',
  $$status NOT IN ('scheduled', 'completed', 'cancelled', 'no-show')$$, 'cancelled');

SELECT pg_temp.normalize('reports', 'status',
  $$status IS NULL OR status NOT IN ('pending', 'investigating', 'reviewed', 'resolved', 'dismissed')$$, 'pending');

SELECT pg_temp.replace_check('worker_profiles', 'verification_status', 'worker_profiles_verification_status_check',
  $$verification_status IN ('pending', 'approved', 'rejected')$$);
SELECT pg_temp.replace_check('employer_profiles', 'verification_status', 'employer_profiles_verification_status_check',
  $$verification_status IN ('pending', 'approved', 'rejected')$$);
SELECT pg_temp.replace_check('jobs', 'status', 'jobs_status_check',
  $$status IN ('draft', 'open', 'closed', 'filled', 'cancelled')$$);
SELECT pg_temp.replace_check('applications', 'status', 'applications_status_check',
  $$status IN ('pending', 'shortlisted', 'hired', 'rejected', 'withdrawn')$$);
SELECT pg_temp.replace_check('connections', 'status', 'connections_status_check',
  $$status IN ('pending', 'approved', 'rejected')$$);
SELECT pg_temp.replace_check('credit_transactions', 'status', 'credit_transactions_status_check',
  $$status IN ('pending', 'completed', 'failed')$$);
SELECT pg_temp.replace_check('subscriptions', 'status', 'subscriptions_status_check',
  $$status IN ('pending', 'active', 'cancelled', 'expired')$$);
SELECT pg_temp.replace_check('scheduled_interviews', 'status', 'scheduled_interviews_status_check',
  $$status IN ('scheduled', 'completed', 'cancelled', 'no-show')$$);
-- 'reviewed' is written by the admin Reports page; the legacy CHECK rejected it.
SELECT pg_temp.replace_check('reports', 'status', 'reports_status_check',
  $$status IN ('pending', 'investigating', 'reviewed', 'resolved', 'dismissed')$$);
SELECT pg_temp.replace_check('users', 'role', 'users_role_check',
  $$role IN ('worker', 'employer', 'admin')$$);

-- A CHECK lets NULL through, so the vocabulary is only enforced with NOT NULL too.
ALTER TABLE public.worker_profiles      ALTER COLUMN verification_status SET NOT NULL;
ALTER TABLE public.employer_profiles    ALTER COLUMN verification_status SET NOT NULL;
ALTER TABLE public.jobs                 ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.applications         ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.connections          ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.credit_transactions  ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.subscriptions        ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.scheduled_interviews ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.reports              ALTER COLUMN status SET NOT NULL;

-- A row inserted without an explicit status must not skip moderation or payment.
-- (Legacy defaults were 'open' and 'active'; every code path sets the status
-- explicitly, so only forgotten inserts are affected.)
ALTER TABLE public.jobs          ALTER COLUMN status SET DEFAULT 'draft';
ALTER TABLE public.subscriptions ALTER COLUMN status SET DEFAULT 'pending';

-- 2. Credits: one balance row per employer, never negative ----------------------

-- Duplicates came from the old read-then-insert race. Updates always hit every row
-- of an employer with the same value, so the copies usually agree; when they do
-- not, keep the largest balance (never take paid credits away) and log the rest.
WITH ranked AS (
  SELECT c.*,
         row_number() OVER (PARTITION BY employer_id
                            ORDER BY credits_remaining DESC NULLS LAST, updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id) AS rn,
         max(credits_used) OVER (PARTITION BY employer_id) AS max_used
    FROM public.credits c
), logged AS (
  INSERT INTO migration_audit.removed_rows (migration, table_name, reason, row_data)
  SELECT 'constraints', 'credits', 'duplicate balance row for employer', to_jsonb(r) - 'rn' - 'max_used'
    FROM ranked r WHERE rn > 1
  RETURNING row_data
)
DELETE FROM public.credits c USING logged l WHERE c.id = (l.row_data ->> 'id')::uuid;

UPDATE public.credits c
   SET credits_used = sub.max_used
  FROM (SELECT employer_id, max(credits_used) AS max_used
          FROM migration_audit.removed_rows rr
          CROSS JOIN LATERAL (SELECT (rr.row_data ->> 'employer_id') AS employer_id,
                                     (rr.row_data ->> 'credits_used')::int AS credits_used) x
         WHERE rr.migration = 'constraints' AND rr.table_name = 'credits'
         GROUP BY employer_id) sub
 WHERE c.employer_id = sub.employer_id
   AND c.credits_used < sub.max_used;

SELECT pg_temp.normalize('credits', 'credits_remaining', $$credits_remaining IS NULL OR credits_remaining < 0$$, '0');
SELECT pg_temp.normalize('credits', 'credits_used', $$credits_used IS NULL OR credits_used < 0$$, '0');

ALTER TABLE public.credits ALTER COLUMN credits_remaining SET NOT NULL;
ALTER TABLE public.credits ALTER COLUMN credits_used SET NOT NULL;
ALTER TABLE public.credits DROP CONSTRAINT IF EXISTS credits_employer_id_key;
ALTER TABLE public.credits ADD CONSTRAINT credits_employer_id_key UNIQUE (employer_id);
SELECT pg_temp.replace_check('credits', 'credits_remaining', 'credits_remaining_nonnegative', 'credits_remaining >= 0');
SELECT pg_temp.replace_check('credits', 'credits_used', 'credits_used_nonnegative', 'credits_used >= 0');

-- 3. Payments: each Razorpay order and payment is credited at most once ---------

DO $$
DECLARE
  dup_orders bigint;
  dup_payments bigint;
BEGIN
  SELECT count(*) INTO dup_orders FROM (
    SELECT razorpay_order_id FROM public.credit_transactions
     WHERE razorpay_order_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1) d;
  SELECT count(*) INTO dup_payments FROM (
    SELECT razorpay_payment_id FROM public.credit_transactions
     WHERE razorpay_payment_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1) d;
  IF dup_orders > 0 OR dup_payments > 0 THEN
    RAISE EXCEPTION 'constraints migration stopped: % duplicated razorpay_order_id and % duplicated razorpay_payment_id values in credit_transactions. Resolve them by hand (db/ops/MIGRATE_FROM_SUPABASE.md, "Duplicate Razorpay ids") and rerun.',
      dup_orders, dup_payments;
  END IF;
END $$;

ALTER TABLE public.credit_transactions DROP CONSTRAINT IF EXISTS credit_transactions_razorpay_order_id_key;
ALTER TABLE public.credit_transactions ADD CONSTRAINT credit_transactions_razorpay_order_id_key UNIQUE (razorpay_order_id);
ALTER TABLE public.credit_transactions DROP CONSTRAINT IF EXISTS credit_transactions_razorpay_payment_id_key;
ALTER TABLE public.credit_transactions ADD CONSTRAINT credit_transactions_razorpay_payment_id_key UNIQUE (razorpay_payment_id);
SELECT pg_temp.replace_check('credit_transactions', 'credits', 'credit_transactions_credits_nonnegative', 'credits >= 0');
SELECT pg_temp.replace_check('credit_transactions', 'amount', 'credit_transactions_amount_nonnegative', 'amount >= 0');

-- CONTRACTS.md §6 A2: a paid plan is bought through a normal order; apply_payment
-- activates the subscription row that carries the same order id.
ALTER TABLE public.credit_transactions ADD COLUMN IF NOT EXISTS plan text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS razorpay_order_id text;
ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_razorpay_order_id_key;
ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_razorpay_order_id_key UNIQUE (razorpay_order_id);

-- 4. Foreign keys on the Phase 1 tables -----------------------------------------
-- Money records (payments, subscriptions) RESTRICT user deletion: they must be
-- kept for accounting, and users are soft-deleted instead. Everything
-- that only describes activity cascades with its owner.
SELECT pg_temp.add_fk('credits', 'credits_employer_id_fkey',
  'FOREIGN KEY (employer_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_fk('credit_transactions', 'credit_transactions_employer_id_fkey',
  'FOREIGN KEY (employer_id) REFERENCES public.users(id) ON DELETE RESTRICT');
SELECT pg_temp.add_fk('subscriptions', 'subscriptions_employer_id_fkey',
  'FOREIGN KEY (employer_id) REFERENCES public.users(id) ON DELETE RESTRICT');
SELECT pg_temp.add_fk('scheduled_interviews', 'scheduled_interviews_worker_id_fkey',
  'FOREIGN KEY (worker_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_fk('scheduled_interviews', 'scheduled_interviews_employer_id_fkey',
  'FOREIGN KEY (employer_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_fk('scheduled_interviews', 'scheduled_interviews_application_id_fkey',
  'FOREIGN KEY (application_id) REFERENCES public.applications(id) ON DELETE CASCADE');
SELECT pg_temp.add_fk('scheduled_interviews', 'scheduled_interviews_job_id_fkey',
  'FOREIGN KEY (job_id) REFERENCES public.jobs(id) ON DELETE CASCADE');
SELECT pg_temp.add_fk('job_alert_preferences', 'job_alert_preferences_worker_id_fkey',
  'FOREIGN KEY (worker_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_fk('worker_boosts', 'worker_boosts_worker_id_fkey',
  'FOREIGN KEY (worker_id) REFERENCES public.users(id) ON DELETE CASCADE');

-- Record how many orphans each unvalidated FK is carrying, for the owner.
DO $$
DECLARE
  c record;
  n bigint;
BEGIN
  FOR c IN
    SELECT con.conname, rel.relname AS tbl, a.attname AS col, frel.relname AS ftbl
      FROM pg_constraint con
      JOIN pg_class rel  ON rel.oid = con.conrelid
      JOIN pg_class frel ON frel.oid = con.confrelid
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
     WHERE con.contype = 'f' AND NOT con.convalidated
       AND rel.relnamespace = 'public'::regnamespace
  LOOP
    EXECUTE format('SELECT count(*) FROM public.%I t WHERE t.%I IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.%I f WHERE f.id = t.%I)',
                   c.tbl, c.col, c.ftbl, c.col) INTO n;
    UPDATE migration_audit.orphans SET orphan_count = n WHERE constraint_name = c.conname AND orphan_count = -1;
  END LOOP;
END $$;

-- 5. updated_at on every table the app updates -----------------------------------
-- Append-only tables (saved_jobs, job_views, admin_logs, credit_ledger) and the
-- retired referrals table are left out on purpose.
ALTER TABLE public.connections          ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.credit_transactions  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.subscriptions        ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.reports              ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.reviews              ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.notifications        ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.otp_verifications    ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.application_limits   ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.worker_boosts        ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.testimonials         ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'worker_profiles', 'employer_profiles', 'jobs', 'applications', 'job_templates',
    'connections', 'credits', 'credit_transactions', 'subscriptions', 'scheduled_interviews',
    'job_alert_preferences', 'reports', 'reviews', 'notifications', 'otp_verifications',
    'application_limits', 'worker_boosts', 'testimonials']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON public.%1$I
                      FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
END $$;

-- The audit trail is for the owner, not the application role.
REVOKE ALL ON ALL TABLES IN SCHEMA migration_audit FROM PUBLIC;

-- migrate:down

-- Removes what the up section added. Normalized values stay normalized; the
-- originals are in migration_audit.normalized_values, which is kept.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'connections', 'credits', 'credit_transactions', 'subscriptions', 'scheduled_interviews',
    'job_alert_preferences', 'reports', 'reviews', 'notifications', 'otp_verifications',
    'application_limits', 'worker_boosts', 'testimonials']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'connections', 'credit_transactions', 'subscriptions', 'reports', 'reviews',
    'notifications', 'otp_verifications', 'application_limits', 'worker_boosts', 'testimonials']
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP COLUMN IF EXISTS updated_at', t);
  END LOOP;
END $$;

ALTER TABLE public.credits              DROP CONSTRAINT IF EXISTS credits_employer_id_fkey;
ALTER TABLE public.credit_transactions  DROP CONSTRAINT IF EXISTS credit_transactions_employer_id_fkey;
ALTER TABLE public.subscriptions        DROP CONSTRAINT IF EXISTS subscriptions_employer_id_fkey;
ALTER TABLE public.scheduled_interviews DROP CONSTRAINT IF EXISTS scheduled_interviews_worker_id_fkey;
ALTER TABLE public.scheduled_interviews DROP CONSTRAINT IF EXISTS scheduled_interviews_employer_id_fkey;
ALTER TABLE public.scheduled_interviews DROP CONSTRAINT IF EXISTS scheduled_interviews_application_id_fkey;
ALTER TABLE public.scheduled_interviews DROP CONSTRAINT IF EXISTS scheduled_interviews_job_id_fkey;
ALTER TABLE public.job_alert_preferences DROP CONSTRAINT IF EXISTS job_alert_preferences_worker_id_fkey;
ALTER TABLE public.worker_boosts        DROP CONSTRAINT IF EXISTS worker_boosts_worker_id_fkey;

ALTER TABLE public.subscriptions DROP COLUMN IF EXISTS razorpay_order_id;
ALTER TABLE public.credit_transactions DROP COLUMN IF EXISTS plan;
ALTER TABLE public.credit_transactions
  DROP CONSTRAINT IF EXISTS credit_transactions_razorpay_order_id_key,
  DROP CONSTRAINT IF EXISTS credit_transactions_razorpay_payment_id_key,
  DROP CONSTRAINT IF EXISTS credit_transactions_credits_nonnegative,
  DROP CONSTRAINT IF EXISTS credit_transactions_amount_nonnegative,
  DROP CONSTRAINT IF EXISTS credit_transactions_status_check;
ALTER TABLE public.credits
  DROP CONSTRAINT IF EXISTS credits_employer_id_key,
  DROP CONSTRAINT IF EXISTS credits_remaining_nonnegative,
  DROP CONSTRAINT IF EXISTS credits_used_nonnegative,
  ALTER COLUMN credits_remaining DROP NOT NULL,
  ALTER COLUMN credits_used DROP NOT NULL;
ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
ALTER TABLE public.scheduled_interviews DROP CONSTRAINT IF EXISTS scheduled_interviews_status_check;

ALTER TABLE public.worker_profiles      ALTER COLUMN verification_status DROP NOT NULL;
ALTER TABLE public.employer_profiles    ALTER COLUMN verification_status DROP NOT NULL;
ALTER TABLE public.jobs                 ALTER COLUMN status DROP NOT NULL;
ALTER TABLE public.applications         ALTER COLUMN status DROP NOT NULL;
ALTER TABLE public.connections          ALTER COLUMN status DROP NOT NULL;
ALTER TABLE public.credit_transactions  ALTER COLUMN status DROP NOT NULL;
ALTER TABLE public.subscriptions        ALTER COLUMN status DROP NOT NULL;
ALTER TABLE public.scheduled_interviews ALTER COLUMN status DROP NOT NULL;
ALTER TABLE public.reports              ALTER COLUMN status DROP NOT NULL;

ALTER TABLE public.jobs          ALTER COLUMN status SET DEFAULT 'open';
ALTER TABLE public.subscriptions ALTER COLUMN status SET DEFAULT 'active';

-- The legacy vocabularies. NOT VALID because rows may now hold values the old
-- lists did not have (for example a 'reviewed' report).
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_status_check;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_status_check
  CHECK (status IN ('draft', 'pending', 'open', 'active', 'closed', 'filled', 'cancelled')) NOT VALID;
ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_status_check;
ALTER TABLE public.reports ADD CONSTRAINT reports_status_check
  CHECK (status IN ('pending', 'investigating', 'resolved', 'dismissed')) NOT VALID;
