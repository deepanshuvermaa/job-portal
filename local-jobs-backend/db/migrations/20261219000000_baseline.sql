-- migrate:up

-- Baseline: the LocalJobs schema as the application uses it today.
--
-- Rebuilt from the legacy scripts (now in archive/sql/), in the order they were
-- run against the old Supabase database:
--   1. MIGRATION_FIREBASE_AUTH.sql                         tables, TEXT user ids, triggers
--   2. local-jobs-backend/MIGRATION_CONNECTIONS.sql        connections
--   3. local-jobs-backend/SCHEMA_UPDATES.sql               templates, job_views, referrals, limits
--   4. local-jobs-backend/src/migrations/phase1_platform_upgrade.sql   credits, subscriptions, ...
--   5. URGENT_FIX_JOBS_TABLE.sql                           jobs status CHECK, approved_at/by
-- plus section B: columns the code reads or writes that no legacy script defines
-- (production drift, see db/CONTRACT_NOTES.md §3).
--
-- Left out on purpose:
--   * the DROP TABLE block of MIGRATION_FIREBASE_AUTH.sql;
--   * src/database/schema/connection_requests.sql, which references a table that
--     never existed (job_applications) and UUID user ids, so it never applied;
--   * the testimonial INSERTs of phase1_platform_upgrade.sql (data, not schema;
--     demo rows are in db/seed.sql);
--   * the diagnostic SELECTs and one-off UPDATEs of the FIX_/DEBUG_/CHECK_ scripts.
--
-- On Railway this runs first on an empty database; production rows are then
-- restored into it (db/ops/MIGRATE_FROM_SUPABASE.md) and the later migrations
-- normalize them. So this schema must accept every column the old database has.
--
-- Every statement is idempotent (IF NOT EXISTS, add-if-missing constraints,
-- DROP TRIGGER IF EXISTS + CREATE, CREATE OR REPLACE), so rerunning the up
-- section against an existing schema only adds what is missing.

-- Add a constraint unless one with that name exists. Foreign keys are added this
-- way (not inline) so that rerunning against an existing schema is a no-op.
CREATE OR REPLACE FUNCTION pg_temp.add_constraint_if_missing(p_table regclass, p_name text, p_def text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = p_table AND conname = p_name) THEN
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', p_table, p_name, p_def);
  END IF;
END $$;

-- A. Legacy schema

-- functions
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = pg_catalog.now();
  RETURN NEW;
END;
$$;

-- users
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY, -- Firebase UID
  phone VARCHAR(15) UNIQUE NOT NULL,
  email VARCHAR(255) UNIQUE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('worker', 'employer', 'admin')),
  is_verified BOOLEAN DEFAULT FALSE,
  is_active BOOLEAN DEFAULT TRUE,
  language VARCHAR(10) DEFAULT 'en',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- worker_profiles
CREATE TABLE IF NOT EXISTS public.worker_profiles (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT UNIQUE,
  full_name VARCHAR(255) NOT NULL,
  date_of_birth DATE,
  gender VARCHAR(20) CHECK (gender IN ('male', 'female', 'other')),
  address TEXT,
  city VARCHAR(100),
  state VARCHAR(100),
  pincode VARCHAR(10),
  latitude DECIMAL(10, 8),
  longitude DECIMAL(11, 8),
  aadhaar_front_url TEXT,
  aadhaar_back_url TEXT,
  photo_url TEXT,
  resume_url TEXT,
  aadhaar_number VARCHAR(12),
  aadhaar_name VARCHAR(255),
  ocr_confidence DECIMAL(5, 2),
  ocr_verified BOOLEAN DEFAULT FALSE,
  skills TEXT[],
  experience_years INTEGER DEFAULT 0,
  preferred_job_types TEXT[],
  preferred_locations TEXT[],
  bio TEXT,
  verification_status VARCHAR(20) DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  verified_by TEXT,
  verified_at TIMESTAMP WITH TIME ZONE,
  rejection_reason TEXT,
  average_rating DECIMAL(3, 2) DEFAULT 0.00 CHECK (average_rating >= 0 AND average_rating <= 5),
  total_ratings INTEGER DEFAULT 0,
  total_hires INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
SELECT pg_temp.add_constraint_if_missing('public.worker_profiles', 'worker_profiles_user_id_fkey',
  'FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.worker_profiles', 'worker_profiles_verified_by_fkey',
  'FOREIGN KEY (verified_by) REFERENCES public.users(id)');

-- employer_profiles
CREATE TABLE IF NOT EXISTS public.employer_profiles (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT UNIQUE,
  business_name VARCHAR(255) NOT NULL,
  business_type VARCHAR(50) CHECK (business_type IN ('individual', 'company', 'contractor', 'other')),
  contact_person VARCHAR(255),
  address TEXT,
  city VARCHAR(100),
  state VARCHAR(100),
  pincode VARCHAR(10),
  latitude DECIMAL(10, 8),
  longitude DECIMAL(11, 8),
  gst_certificate_url TEXT,
  business_license_url TEXT,
  pan_card_url TEXT,
  gst_number VARCHAR(15),
  pan_number VARCHAR(10),
  ocr_confidence DECIMAL(5, 2),
  ocr_verified BOOLEAN DEFAULT FALSE,
  description TEXT,
  industry VARCHAR(100),
  employee_count VARCHAR(50),
  verification_status VARCHAR(20) DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  verified_by TEXT,
  verified_at TIMESTAMP WITH TIME ZONE,
  rejection_reason TEXT,
  average_rating DECIMAL(3, 2) DEFAULT 0.00 CHECK (average_rating >= 0 AND average_rating <= 5),
  total_ratings INTEGER DEFAULT 0,
  total_hires INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
SELECT pg_temp.add_constraint_if_missing('public.employer_profiles', 'employer_profiles_user_id_fkey',
  'FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.employer_profiles', 'employer_profiles_verified_by_fkey',
  'FOREIGN KEY (verified_by) REFERENCES public.users(id)');

-- jobs
CREATE TABLE IF NOT EXISTS public.jobs (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  employer_id TEXT,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  job_type VARCHAR(50) NOT NULL,
  employment_type VARCHAR(50) NOT NULL CHECK (employment_type IN ('full-time', 'part-time', 'contract', 'daily-wage', 'temporary')),
  location TEXT NOT NULL,
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100),
  pincode VARCHAR(10),
  latitude DECIMAL(10, 8),
  longitude DECIMAL(11, 8),
  salary_min DECIMAL(10, 2),
  salary_max DECIMAL(10, 2),
  salary_type VARCHAR(20) CHECK (salary_type IN ('hourly', 'daily', 'monthly', 'fixed', 'negotiable')),
  required_skills TEXT[],
  experience_required INTEGER DEFAULT 0,
  education_required VARCHAR(100),
  vacancies INTEGER DEFAULT 1,
  benefits TEXT[],
  working_hours VARCHAR(100),
  contact_phone VARCHAR(15),
  contact_email VARCHAR(255),
  -- status CHECK is added below in the form URGENT_FIX_JOBS_TABLE.sql left it.
  status VARCHAR(20) DEFAULT 'open',
  is_featured BOOLEAN DEFAULT FALSE,
  expiry_date TIMESTAMP WITH TIME ZONE,
  views_count INTEGER DEFAULT 0,
  applications_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
SELECT pg_temp.add_constraint_if_missing('public.jobs', 'jobs_employer_id_fkey',
  'FOREIGN KEY (employer_id) REFERENCES public.users(id) ON DELETE CASCADE');
-- URGENT_FIX_JOBS_TABLE.sql left this permissive set; the constraints migration tightens it.
SELECT pg_temp.add_constraint_if_missing('public.jobs', 'jobs_status_check',
  $$CHECK (status IN ('draft', 'pending', 'open', 'active', 'closed', 'filled', 'cancelled'))$$);
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS approved_by TEXT;
SELECT pg_temp.add_constraint_if_missing('public.jobs', 'jobs_approved_by_fkey',
  'FOREIGN KEY (approved_by) REFERENCES public.users(id)');

-- applications
CREATE TABLE IF NOT EXISTS public.applications (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  job_id TEXT,
  worker_id TEXT,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'shortlisted', 'rejected', 'hired', 'withdrawn')),
  cover_letter TEXT,
  expected_salary DECIMAL(10, 2),
  available_from DATE,
  employer_notes TEXT,
  interview_scheduled_at TIMESTAMP WITH TIME ZONE,
  interview_location TEXT,
  applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  status_updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  hired_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (job_id, worker_id)
);
SELECT pg_temp.add_constraint_if_missing('public.applications', 'applications_job_id_fkey',
  'FOREIGN KEY (job_id) REFERENCES public.jobs(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.applications', 'applications_worker_id_fkey',
  'FOREIGN KEY (worker_id) REFERENCES public.users(id) ON DELETE CASCADE');

-- reviews
CREATE TABLE IF NOT EXISTS public.reviews (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reviewer_id TEXT,
  reviewee_id TEXT,
  job_id TEXT,
  application_id TEXT,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT,
  review_type VARCHAR(30) CHECK (review_type IN ('worker_to_employer', 'employer_to_worker')),
  is_verified BOOLEAN DEFAULT FALSE,
  is_visible BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (reviewer_id, reviewee_id, job_id)
);
SELECT pg_temp.add_constraint_if_missing('public.reviews', 'reviews_reviewer_id_fkey',
  'FOREIGN KEY (reviewer_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.reviews', 'reviews_reviewee_id_fkey',
  'FOREIGN KEY (reviewee_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.reviews', 'reviews_job_id_fkey',
  'FOREIGN KEY (job_id) REFERENCES public.jobs(id)');
SELECT pg_temp.add_constraint_if_missing('public.reviews', 'reviews_application_id_fkey',
  'FOREIGN KEY (application_id) REFERENCES public.applications(id)');

-- saved_jobs
CREATE TABLE IF NOT EXISTS public.saved_jobs (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  worker_id TEXT,
  job_id TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (worker_id, job_id)
);
SELECT pg_temp.add_constraint_if_missing('public.saved_jobs', 'saved_jobs_worker_id_fkey',
  'FOREIGN KEY (worker_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.saved_jobs', 'saved_jobs_job_id_fkey',
  'FOREIGN KEY (job_id) REFERENCES public.jobs(id) ON DELETE CASCADE');

-- notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT FALSE,
  link TEXT,
  metadata JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
SELECT pg_temp.add_constraint_if_missing('public.notifications', 'notifications_user_id_fkey',
  'FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE');

-- reports
CREATE TABLE IF NOT EXISTS public.reports (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reporter_id TEXT,
  reported_user_id TEXT,
  reported_job_id TEXT,
  reason VARCHAR(50) NOT NULL CHECK (reason IN ('fake_profile', 'spam', 'harassment', 'fraud', 'inappropriate_content', 'other')),
  description TEXT NOT NULL,
  status VARCHAR(20) DEFAULT 'pending',
  admin_notes TEXT,
  resolved_by TEXT,
  resolved_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
SELECT pg_temp.add_constraint_if_missing('public.reports', 'reports_status_check',
  $$CHECK (status IN ('pending', 'investigating', 'resolved', 'dismissed'))$$);
SELECT pg_temp.add_constraint_if_missing('public.reports', 'reports_reporter_id_fkey',
  'FOREIGN KEY (reporter_id) REFERENCES public.users(id)');
SELECT pg_temp.add_constraint_if_missing('public.reports', 'reports_reported_user_id_fkey',
  'FOREIGN KEY (reported_user_id) REFERENCES public.users(id)');
SELECT pg_temp.add_constraint_if_missing('public.reports', 'reports_reported_job_id_fkey',
  'FOREIGN KEY (reported_job_id) REFERENCES public.jobs(id)');
SELECT pg_temp.add_constraint_if_missing('public.reports', 'reports_resolved_by_fkey',
  'FOREIGN KEY (resolved_by) REFERENCES public.users(id)');

-- otp_verifications
-- Legacy default was uuid_generate_v4() (uuid-ossp); gen_random_uuid() is the
-- built-in equivalent and needs no extension.
CREATE TABLE IF NOT EXISTS public.otp_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(15) NOT NULL,
  otp_hash VARCHAR(255) NOT NULL,
  purpose VARCHAR(50) NOT NULL CHECK (purpose IN ('registration', 'login', 'password_reset', 'phone_verification')),
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  is_verified BOOLEAN DEFAULT FALSE,
  attempts INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- admin_logs
CREATE TABLE IF NOT EXISTS public.admin_logs (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  admin_id TEXT,
  action VARCHAR(100) NOT NULL,
  target_user_id TEXT,
  target_job_id TEXT,
  details JSONB,
  ip_address VARCHAR(45),
  user_agent TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
SELECT pg_temp.add_constraint_if_missing('public.admin_logs', 'admin_logs_admin_id_fkey',
  'FOREIGN KEY (admin_id) REFERENCES public.users(id)');
SELECT pg_temp.add_constraint_if_missing('public.admin_logs', 'admin_logs_target_user_id_fkey',
  'FOREIGN KEY (target_user_id) REFERENCES public.users(id)');
SELECT pg_temp.add_constraint_if_missing('public.admin_logs', 'admin_logs_target_job_id_fkey',
  'FOREIGN KEY (target_job_id) REFERENCES public.jobs(id)');

-- connections
-- MIGRATION_CONNECTIONS.sql
CREATE TABLE IF NOT EXISTS public.connections (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  application_id TEXT,
  worker_id TEXT,
  employer_id TEXT,
  status TEXT CHECK (status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  approved_at TIMESTAMP WITH TIME ZONE,
  approved_by TEXT,
  rejected_at TIMESTAMP WITH TIME ZONE,
  rejected_by TEXT,
  admin_notes TEXT
);
SELECT pg_temp.add_constraint_if_missing('public.connections', 'connections_application_id_fkey',
  'FOREIGN KEY (application_id) REFERENCES public.applications(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.connections', 'connections_worker_id_fkey',
  'FOREIGN KEY (worker_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.connections', 'connections_employer_id_fkey',
  'FOREIGN KEY (employer_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.connections', 'connections_approved_by_fkey',
  'FOREIGN KEY (approved_by) REFERENCES public.users(id)');
SELECT pg_temp.add_constraint_if_missing('public.connections', 'connections_rejected_by_fkey',
  'FOREIGN KEY (rejected_by) REFERENCES public.users(id)');
COMMENT ON TABLE public.connections IS 'Tracks connection requests between workers and employers requiring admin approval';
COMMENT ON COLUMN public.connections.status IS 'Connection status: pending, approved, rejected';
COMMENT ON COLUMN public.connections.admin_notes IS 'Admin notes about approval/rejection decision';

-- SCHEMA_UPDATES.sql
ALTER TABLE public.worker_profiles
  ADD COLUMN IF NOT EXISTS alternate_phones JSONB DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS profile_photo_url TEXT,
  ADD COLUMN IF NOT EXISTS has_resume BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS work_history JSONB DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS "references" JSONB DEFAULT '[]';

ALTER TABLE public.employer_profiles
  ADD COLUMN IF NOT EXISTS alternate_phones JSONB DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS profile_photo_url TEXT,
  ADD COLUMN IF NOT EXISTS company_logo_url TEXT;

ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS last_extended_at TIMESTAMP WITH TIME ZONE;

CREATE TABLE IF NOT EXISTS public.job_templates (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  employer_id TEXT,
  template_name VARCHAR(255) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  job_type VARCHAR(50) NOT NULL,
  employment_type VARCHAR(50) NOT NULL,
  location TEXT NOT NULL,
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100),
  pincode VARCHAR(10),
  salary_min DECIMAL(10, 2),
  salary_max DECIMAL(10, 2),
  salary_type VARCHAR(20),
  required_skills TEXT[],
  experience_required INTEGER DEFAULT 0,
  education_required VARCHAR(100),
  vacancies INTEGER DEFAULT 1,
  benefits TEXT[],
  working_hours VARCHAR(100),
  contact_phone VARCHAR(15),
  contact_email VARCHAR(255),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
SELECT pg_temp.add_constraint_if_missing('public.job_templates', 'job_templates_employer_id_fkey',
  'FOREIGN KEY (employer_id) REFERENCES public.users(id) ON DELETE CASCADE');

CREATE TABLE IF NOT EXISTS public.job_views (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  job_id TEXT,
  worker_id TEXT,
  viewed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  ip_address VARCHAR(45),
  user_agent TEXT
);
SELECT pg_temp.add_constraint_if_missing('public.job_views', 'job_views_job_id_fkey',
  'FOREIGN KEY (job_id) REFERENCES public.jobs(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.job_views', 'job_views_worker_id_fkey',
  'FOREIGN KEY (worker_id) REFERENCES public.users(id) ON DELETE SET NULL');

CREATE TABLE IF NOT EXISTS public.referrals (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  referrer_id TEXT,
  referred_id TEXT,
  referral_code VARCHAR(20) UNIQUE NOT NULL,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  verified_at TIMESTAMP WITH TIME ZONE,
  UNIQUE (referrer_id, referred_id)
);
SELECT pg_temp.add_constraint_if_missing('public.referrals', 'referrals_referrer_id_fkey',
  'FOREIGN KEY (referrer_id) REFERENCES public.users(id) ON DELETE CASCADE');
SELECT pg_temp.add_constraint_if_missing('public.referrals', 'referrals_referred_id_fkey',
  'FOREIGN KEY (referred_id) REFERENCES public.users(id) ON DELETE CASCADE');

CREATE TABLE IF NOT EXISTS public.application_limits (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  worker_id TEXT,
  application_date DATE NOT NULL,
  application_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (worker_id, application_date)
);
SELECT pg_temp.add_constraint_if_missing('public.application_limits', 'application_limits_worker_id_fkey',
  'FOREIGN KEY (worker_id) REFERENCES public.users(id) ON DELETE CASCADE');

-- phase1_platform_upgrade.sql
-- No foreign keys or status CHECKs here on purpose: that is how the old database
-- has these tables. The constraints migration adds them after the data is in.
CREATE TABLE IF NOT EXISTS public.credits (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  employer_id TEXT NOT NULL,
  credits_remaining INTEGER DEFAULT 0,
  credits_used INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.credit_transactions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  employer_id TEXT NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  credits INTEGER NOT NULL,
  payment_id VARCHAR(255),
  razorpay_order_id VARCHAR(255),
  razorpay_payment_id VARCHAR(255),
  razorpay_signature VARCHAR(255),
  status VARCHAR(20) DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  employer_id TEXT NOT NULL,
  plan VARCHAR(20) NOT NULL,
  credits_per_month INTEGER NOT NULL,
  max_active_jobs INTEGER NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  razorpay_subscription_id VARCHAR(255),
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.scheduled_interviews (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  application_id TEXT,
  worker_id TEXT NOT NULL,
  employer_id TEXT NOT NULL,
  job_id TEXT,
  interview_type VARCHAR(20) NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER DEFAULT 30,
  location TEXT,
  meeting_link TEXT,
  notes TEXT,
  status VARCHAR(20) DEFAULT 'scheduled',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.job_alert_preferences (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  worker_id TEXT NOT NULL UNIQUE,
  categories TEXT[] DEFAULT '{}',
  cities TEXT[] DEFAULT '{}',
  min_salary INTEGER,
  employment_types TEXT[] DEFAULT '{}',
  is_active BOOLEAN DEFAULT true,
  frequency VARCHAR(20) DEFAULT 'daily',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.testimonials (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  quote TEXT NOT NULL,
  quote_hindi TEXT,
  author_name VARCHAR(255) NOT NULL,
  author_role VARCHAR(100),
  author_company VARCHAR(255),
  photo_url TEXT,
  is_active BOOLEAN DEFAULT true,
  display_order INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.worker_boosts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  worker_id TEXT NOT NULL,
  boost_type VARCHAR(30) NOT NULL,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  payment_id VARCHAR(255),
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.employer_profiles ADD COLUMN IF NOT EXISTS auto_approve_jobs BOOLEAN DEFAULT false;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS is_remote BOOLEAN DEFAULT false;
ALTER TABLE public.employer_profiles ADD COLUMN IF NOT EXISTS avg_response_hours DECIMAL(5,1);
ALTER TABLE public.worker_profiles ADD COLUMN IF NOT EXISTS is_boosted BOOLEAN DEFAULT false;
ALTER TABLE public.worker_profiles ADD COLUMN IF NOT EXISTS boost_expires_at TIMESTAMPTZ;

-- B. Columns the application code uses that no legacy script defines
--    (production drift). Inventory: db/CONTRACT_NOTES.md §3.

-- worker_profiles: written by /firebase-auth/register/worker and the profile edit form.
ALTER TABLE public.worker_profiles
  ADD COLUMN IF NOT EXISTS minimum_salary INTEGER,          -- rupees per month
  ADD COLUMN IF NOT EXISTS joining_days TEXT,               -- free text from the onboarding form
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS expected_salary DECIMAL(10, 2);  -- read by job recommendations (app.ts)

-- employer_profiles: written by register/employer and /employers/upload-document.
ALTER TABLE public.employer_profiles
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS visiting_card_url TEXT;

-- jobs: sent by the frontend PostJob form through POST /api/employers/jobs.
ALTER TABLE public.jobs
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

-- notifications: interviews.ts and jobAlerts.ts write `data` (the legacy column is
-- `metadata`). Kept for compatibility; new code writes `metadata`.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS data JSONB;

-- C. Indexes
CREATE INDEX IF NOT EXISTS idx_users_phone ON public.users(phone);
CREATE INDEX IF NOT EXISTS idx_users_role ON public.users(role);
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);

CREATE INDEX IF NOT EXISTS idx_worker_profiles_user_id ON public.worker_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_worker_profiles_city ON public.worker_profiles(city);
CREATE INDEX IF NOT EXISTS idx_worker_profiles_verification_status ON public.worker_profiles(verification_status);
CREATE INDEX IF NOT EXISTS idx_worker_profiles_skills ON public.worker_profiles USING GIN(skills);

CREATE INDEX IF NOT EXISTS idx_employer_profiles_user_id ON public.employer_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_employer_profiles_city ON public.employer_profiles(city);
CREATE INDEX IF NOT EXISTS idx_employer_profiles_verification_status ON public.employer_profiles(verification_status);

CREATE INDEX IF NOT EXISTS idx_jobs_employer_id ON public.jobs(employer_id);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON public.jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_city ON public.jobs(city);
CREATE INDEX IF NOT EXISTS idx_jobs_job_type ON public.jobs(job_type);
CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON public.jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_expiry_date ON public.jobs(expiry_date);
CREATE INDEX IF NOT EXISTS idx_jobs_skills ON public.jobs USING GIN(required_skills);
CREATE INDEX IF NOT EXISTS idx_jobs_is_remote ON public.jobs(is_remote) WHERE is_remote = true;

CREATE INDEX IF NOT EXISTS idx_applications_job_id ON public.applications(job_id);
CREATE INDEX IF NOT EXISTS idx_applications_worker_id ON public.applications(worker_id);
CREATE INDEX IF NOT EXISTS idx_applications_status ON public.applications(status);
CREATE INDEX IF NOT EXISTS idx_applications_applied_at ON public.applications(applied_at DESC);

CREATE INDEX IF NOT EXISTS idx_reviews_reviewee_id ON public.reviews(reviewee_id);
CREATE INDEX IF NOT EXISTS idx_reviews_job_id ON public.reviews(job_id);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON public.notifications(is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON public.notifications(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_saved_jobs_worker_id ON public.saved_jobs(worker_id);
CREATE INDEX IF NOT EXISTS idx_saved_jobs_job_id ON public.saved_jobs(job_id);

CREATE INDEX IF NOT EXISTS idx_reports_status ON public.reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_reported_user_id ON public.reports(reported_user_id);

CREATE INDEX IF NOT EXISTS idx_otp_phone ON public.otp_verifications(phone);
CREATE INDEX IF NOT EXISTS idx_otp_expires_at ON public.otp_verifications(expires_at);

CREATE INDEX IF NOT EXISTS idx_admin_logs_admin_id ON public.admin_logs(admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_logs_created_at ON public.admin_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_connections_status ON public.connections(status);
CREATE INDEX IF NOT EXISTS idx_connections_worker ON public.connections(worker_id);
CREATE INDEX IF NOT EXISTS idx_connections_employer ON public.connections(employer_id);
CREATE INDEX IF NOT EXISTS idx_connections_application ON public.connections(application_id);
-- One connection per worker-employer pair.
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_connection ON public.connections(worker_id, employer_id);

CREATE INDEX IF NOT EXISTS idx_job_templates_employer_id ON public.job_templates(employer_id);
CREATE INDEX IF NOT EXISTS idx_job_views_job_id ON public.job_views(job_id);
CREATE INDEX IF NOT EXISTS idx_job_views_worker_id ON public.job_views(worker_id);
CREATE INDEX IF NOT EXISTS idx_job_views_viewed_at ON public.job_views(viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer_id ON public.referrals(referrer_id);
CREATE INDEX IF NOT EXISTS idx_referrals_referred_id ON public.referrals(referred_id);
CREATE INDEX IF NOT EXISTS idx_referrals_code ON public.referrals(referral_code);
CREATE INDEX IF NOT EXISTS idx_application_limits_worker_date ON public.application_limits(worker_id, application_date);

CREATE INDEX IF NOT EXISTS idx_credits_employer ON public.credits(employer_id);
CREATE INDEX IF NOT EXISTS idx_credit_transactions_employer ON public.credit_transactions(employer_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_employer ON public.subscriptions(employer_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_interviews_worker ON public.scheduled_interviews(worker_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_interviews_employer ON public.scheduled_interviews(employer_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_interviews_status ON public.scheduled_interviews(status);
CREATE INDEX IF NOT EXISTS idx_job_alert_preferences_worker ON public.job_alert_preferences(worker_id);
CREATE INDEX IF NOT EXISTS idx_worker_boosts_worker ON public.worker_boosts(worker_id);

-- D. Trigger functions and triggers. Same behaviour as the legacy versions, but
--    schema-qualified with an empty search_path, so a caller cannot redirect them.
CREATE OR REPLACE FUNCTION public.increment_application_count()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  UPDATE public.jobs
     SET applications_count = COALESCE(applications_count, 0) + 1
   WHERE id = NEW.job_id;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_average_rating()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = NEW.reviewee_id;

  IF v_role = 'worker' THEN
    UPDATE public.worker_profiles
       SET total_ratings  = COALESCE(total_ratings, 0) + 1,
           average_rating = (SELECT AVG(r.rating)::numeric(3,2) FROM public.reviews r WHERE r.reviewee_id = NEW.reviewee_id)
     WHERE user_id = NEW.reviewee_id;
  ELSIF v_role = 'employer' THEN
    UPDATE public.employer_profiles
       SET total_ratings  = COALESCE(total_ratings, 0) + 1,
           average_rating = (SELECT AVG(r.rating)::numeric(3,2) FROM public.reviews r WHERE r.reviewee_id = NEW.reviewee_id)
     WHERE user_id = NEW.reviewee_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS update_users_updated_at ON public.users;
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_worker_profiles_updated_at ON public.worker_profiles;
CREATE TRIGGER update_worker_profiles_updated_at BEFORE UPDATE ON public.worker_profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_employer_profiles_updated_at ON public.employer_profiles;
CREATE TRIGGER update_employer_profiles_updated_at BEFORE UPDATE ON public.employer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_jobs_updated_at ON public.jobs;
CREATE TRIGGER update_jobs_updated_at BEFORE UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_applications_updated_at ON public.applications;
CREATE TRIGGER update_applications_updated_at BEFORE UPDATE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_job_templates_updated_at ON public.job_templates;
CREATE TRIGGER update_job_templates_updated_at BEFORE UPDATE ON public.job_templates
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS increment_job_application_count ON public.applications;
CREATE TRIGGER increment_job_application_count AFTER INSERT ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.increment_application_count();

DROP TRIGGER IF EXISTS update_rating_on_review ON public.reviews;
CREATE TRIGGER update_rating_on_review AFTER INSERT ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.update_average_rating();

-- Trigger functions cannot be called directly anyway; the revoke keeps one rule for
-- the whole schema: no function here is executable by PUBLIC.
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column()    FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.increment_application_count() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.update_average_rating()       FROM PUBLIC;

-- migrate:down

-- Drops the whole application schema. Only useful for rebuilding a local or test
-- database; never run against production.
DROP TABLE IF EXISTS
  public.worker_boosts, public.testimonials, public.job_alert_preferences,
  public.scheduled_interviews, public.subscriptions, public.credit_transactions,
  public.credits, public.application_limits, public.referrals, public.job_views,
  public.job_templates, public.connections, public.admin_logs, public.otp_verifications,
  public.reports, public.notifications, public.saved_jobs, public.reviews,
  public.applications, public.jobs, public.employer_profiles, public.worker_profiles,
  public.users
  CASCADE;
DROP FUNCTION IF EXISTS
  public.update_average_rating(),
  public.increment_application_count(),
  public.update_updated_at_column();
