-- migrate:up

-- Indexes for the queries the app actually runs.
--
-- * The job feed filters on status (and usually city) and sorts by newest.
-- * Search uses ILIKE '%term%' on titles, names and cities. A b-tree cannot serve a
--   leading wildcard; a pg_trgm GIN index can, without changing the queries.
-- * Lookups by Razorpay order id are already served by the UNIQUE index from the
--   constraints migration, so no second index is added.
--
-- Plain CREATE INDEX (not CONCURRENTLY) so the migration stays transactional. At
-- current table sizes each build takes well under a second.

-- pg_trgm is the only extension the schema uses (ARCHITECTURE.md; no PostGIS).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_jobs_status_city_created
  ON public.jobs (status, city, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_jobs_title_trgm
  ON public.jobs USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_jobs_city_trgm
  ON public.jobs USING gin (city gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_worker_profiles_full_name_trgm
  ON public.worker_profiles USING gin (full_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_worker_profiles_city_trgm
  ON public.worker_profiles USING gin (city gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_employer_profiles_business_name_trgm
  ON public.employer_profiles USING gin (business_name gin_trgm_ops);

-- otp_verifications stays until the legacy OTP endpoints are gone everywhere; its
-- lookup is "latest OTP for this phone and purpose".
CREATE INDEX IF NOT EXISTS idx_otp_phone_purpose_created
  ON public.otp_verifications (phone, purpose, created_at DESC);

-- One user's notifications, newest first.
CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

-- Foreign keys from the constraints migration that had no supporting index.
CREATE INDEX IF NOT EXISTS idx_scheduled_interviews_application
  ON public.scheduled_interviews (application_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_interviews_job
  ON public.scheduled_interviews (job_id);

-- migrate:down

DROP INDEX IF EXISTS
  public.idx_jobs_status_city_created,
  public.idx_jobs_title_trgm,
  public.idx_jobs_city_trgm,
  public.idx_worker_profiles_full_name_trgm,
  public.idx_worker_profiles_city_trgm,
  public.idx_employer_profiles_business_name_trgm,
  public.idx_otp_phone_purpose_created,
  public.idx_notifications_user_created,
  public.idx_scheduled_interviews_application,
  public.idx_scheduled_interviews_job;
DROP EXTENSION IF EXISTS pg_trgm;
