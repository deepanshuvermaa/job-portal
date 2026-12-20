-- migrate:up

-- Aadhaar: from now on the app keeps only the last four digits.
--
-- The backend writes aadhaar_last4 and stops writing aadhaar_number. The full
-- numbers already stored are copied and wiped by the next migration
-- (mask_aadhaar_IRREVERSIBLE), which refuses to run on real data until the owner
-- records an approval in migration_audit.approvals.

ALTER TABLE public.worker_profiles ADD COLUMN IF NOT EXISTS aadhaar_last4 text;

ALTER TABLE public.worker_profiles DROP CONSTRAINT IF EXISTS worker_profiles_aadhaar_last4_format;
ALTER TABLE public.worker_profiles
  ADD CONSTRAINT worker_profiles_aadhaar_last4_format CHECK (aadhaar_last4 ~ '^[0-9]{4}$');

COMMENT ON COLUMN public.worker_profiles.aadhaar_last4 IS
  'Last four digits of the Aadhaar number, for display only. The full number is never stored.';

-- Gated migrations look here for a recorded, named approval. A row is the audit
-- record of who approved what and when; nothing else writes to this table.
CREATE TABLE IF NOT EXISTS migration_audit.approvals (
  name        text        PRIMARY KEY,
  approved_by text        NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  note        text
);
REVOKE ALL ON migration_audit.approvals FROM PUBLIC;

-- migrate:down

DROP TABLE IF EXISTS migration_audit.approvals;
ALTER TABLE public.worker_profiles DROP CONSTRAINT IF EXISTS worker_profiles_aadhaar_last4_format;
ALTER TABLE public.worker_profiles DROP COLUMN IF EXISTS aadhaar_last4;
