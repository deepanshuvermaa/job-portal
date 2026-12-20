-- Rehearsal only. Columns the old Supabase database most likely gained by hand
-- (the application writes them, but no legacy script creates them). Applied to the
-- rehearsal source after the archive/sql scripts so the source looks like
-- production. The real cutover does not run this file; verify_migration.sh
-- `columns` compares the real source against the target instead.

ALTER TABLE worker_profiles
  ADD COLUMN IF NOT EXISTS minimum_salary INTEGER,
  ADD COLUMN IF NOT EXISTS joining_days TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS expected_salary DECIMAL(10, 2);

ALTER TABLE employer_profiles
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS visiting_card_url TEXT;

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS role TEXT,
  ADD COLUMN IF NOT EXISTS incentives TEXT,
  ADD COLUMN IF NOT EXISTS working_days TEXT,
  ADD COLUMN IF NOT EXISTS perks TEXT[],
  ADD COLUMN IF NOT EXISTS min_age INTEGER,
  ADD COLUMN IF NOT EXISTS max_age INTEGER,
  ADD COLUMN IF NOT EXISTS qualification TEXT,
  ADD COLUMN IF NOT EXISTS gender_preference TEXT,
  ADD COLUMN IF NOT EXISTS contact_person TEXT,
  ADD COLUMN IF NOT EXISTS interview_location TEXT;

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS data JSONB;
