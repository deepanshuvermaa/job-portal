-- migrate:up

-- #############################################################################
-- IRREVERSIBLE. This migration permanently deletes every full Aadhaar number.
--
-- * The owner must approve it before it runs on production data.
-- * Take a backup first (Railway: a manual backup of the volume, or pg_dump).
-- * Deploy the backend that writes only aadhaar_last4 BEFORE this runs; the
--   CHECK added at the end makes any write of a full number fail.
--
-- How it is gated: on a database that holds any full Aadhaar number, the
-- migration stops with an error (and changes nothing) unless this row exists:
--
--   INSERT INTO migration_audit.approvals (name, approved_by, note)
--   VALUES ('mask_aadhaar', '<owner name>', 'backup <id> taken <date>');
--
-- An empty database (CI, tests, a fresh environment) has nothing to wipe, so the
-- migration runs there without approval and only adds the CHECK.
--
-- Why: storing full Aadhaar numbers is restricted by the Aadhaar Act and creates
-- DPDP Act exposure. Production readiness plan §3.2 item 12, Phase 0 item 7.
-- #############################################################################

DO $$
DECLARE
  v_pending bigint;
BEGIN
  SELECT count(*) INTO v_pending FROM public.worker_profiles WHERE aadhaar_number IS NOT NULL;

  IF v_pending > 0 AND NOT EXISTS (SELECT 1 FROM migration_audit.approvals WHERE name = 'mask_aadhaar') THEN
    RAISE EXCEPTION
      'mask_aadhaar_IRREVERSIBLE: % worker profile(s) still hold a full Aadhaar number. This migration wipes them for good. Take a backup, record the owner''s approval with INSERT INTO migration_audit.approvals (name, approved_by) VALUES (''mask_aadhaar'', ''<owner>''), then rerun.',
      v_pending;
  END IF;
END $$;

UPDATE public.worker_profiles
   SET aadhaar_last4 = right(regexp_replace(aadhaar_number, '[^0-9]', '', 'g'), 4)
 WHERE aadhaar_number IS NOT NULL
   AND aadhaar_last4 IS NULL
   AND length(regexp_replace(aadhaar_number, '[^0-9]', '', 'g')) >= 4;

UPDATE public.worker_profiles
   SET aadhaar_number = NULL
 WHERE aadhaar_number IS NOT NULL;

-- The column stays (dropping it would break any old query that names it), but it
-- can no longer hold anything.
ALTER TABLE public.worker_profiles DROP CONSTRAINT IF EXISTS worker_profiles_aadhaar_number_cleared;
ALTER TABLE public.worker_profiles
  ADD CONSTRAINT worker_profiles_aadhaar_number_cleared CHECK (aadhaar_number IS NULL);

COMMENT ON COLUMN public.worker_profiles.aadhaar_number IS
  'Always NULL since mask_aadhaar_IRREVERSIBLE. Use aadhaar_last4.';

-- migrate:down

-- Only the CHECK is removed. The wiped numbers cannot come back from here; the
-- only way back is the backup taken before the up section ran.
ALTER TABLE public.worker_profiles DROP CONSTRAINT IF EXISTS worker_profiles_aadhaar_number_cleared;
COMMENT ON COLUMN public.worker_profiles.aadhaar_number IS NULL;
