-- Rehearsal only: rows shaped like production, including the dirt the
-- normalization has to handle. Every value is invented. Aadhaar numbers start with
-- 0, which UIDAI never issues, so none of them can belong to a real person.
--
-- What each row is for is noted next to it; rehearse.sh checks the outcomes.

INSERT INTO users (id, phone, role, is_verified, is_active, created_at) VALUES
  ('emp-1', '+910000001001', 'employer', true,  true,  now() - interval '120 days'),
  ('emp-2', '+910000001002', 'employer', true,  true,  now() - interval '90 days'),
  ('emp-3', '+910000001003', 'employer', true,  true,  now() - interval '60 days'),
  ('emp-4', '+910000001004', 'employer', false, true,  now() - interval '30 days'),
  ('wk-1',  '+910000002001', 'worker',   true,  true,  now() - interval '100 days'),
  ('wk-2',  '+910000002002', 'worker',   true,  true,  now() - interval '80 days'),
  ('wk-3',  '+910000002003', 'worker',   false, true,  now() - interval '20 days'),
  ('wk-4',  '+910000002004', 'worker',   false, false, now() - interval '10 days'),
  ('adm-1', '+910000003001', 'admin',    true,  true,  now() - interval '200 days');

INSERT INTO worker_profiles (user_id, full_name, city, state, skills, experience_years, verification_status,
                             aadhaar_number, aadhaar_name, ocr_confidence, ocr_verified,
                             minimum_salary, joining_days, contact_phone, work_history) VALUES
  ('wk-1', 'Sample Worker One',   'Jaipur',  'Rajasthan',     ARRAY['cooking'],  4, 'approved', '012345678901', 'SAMPLE ONE', 91.5, true,  12000, 'immediately', '+910000002001', '[{"role": "cook"}]'),
  ('wk-2', 'सैंपल वर्कर दो',          'Lucknow', 'Uttar Pradesh', ARRAY['driving'],  2, 'pending',  '011122223333', 'SAMPLE TWO', 72.0, false, 15000, '7',            NULL,             '[]'),
  ('wk-3', 'Sample Worker Three', 'Pune',    'Maharashtra',   ARRAY[]::text[],   0, 'rejected', '0123-4567',    NULL,         40.0, false, NULL,  NULL,           NULL,             '[]'),
  ('wk-4', 'Sample Worker Four',  'Indore',  'Madhya Pradesh', NULL,             1, 'pending',  NULL,           NULL,         NULL, false, 9000,  '30',           NULL,             '[]');

INSERT INTO employer_profiles (user_id, business_name, business_type, city, state, verification_status,
                               gst_number, pan_number, company_logo_url, visiting_card_url, contact_phone, auto_approve_jobs) VALUES
  ('emp-1', 'Sample Dhaba',          'individual', 'Jaipur', 'Rajasthan',   'approved', NULL,              'ABCDE0000A', 'https://example.invalid/logo1.png', NULL, '+910000001001', true),
  ('emp-2', 'Sample Logistics',      'company',    'Pune',   'Maharashtra', 'approved', '00AAAAA0000A0Z0', NULL,         NULL, 'https://example.invalid/card2.png', NULL, false),
  ('emp-3', 'Sample Security',       'company',    'Delhi',  'Delhi',       'pending',  NULL,              NULL,         NULL, NULL, NULL, false),
  ('emp-4', 'Sample Cleaning Co.',   'contractor', 'Indore', 'Madhya Pradesh', 'rejected', NULL,           NULL,         NULL, NULL, NULL, false);

-- Job statuses from the URGENT_FIX era: 'pending' must become draft, 'active' open.
INSERT INTO jobs (id, employer_id, title, description, job_type, employment_type, location, city, state,
                  salary_min, salary_max, salary_type, status, perks, min_age, max_age, department, gender_preference,
                  views_count, created_at) VALUES
  ('job-1', 'emp-1', 'Cook',            'Tandoor cook',      'cook',     'full-time',  'MI Road',     'Jaipur', 'Rajasthan',   12000, 16000, 'monthly', 'open',      ARRAY['food'], 21, 45, 'Kitchen', 'any', 40, now() - interval '50 days'),
  ('job-2', 'emp-1', 'Helper',          'Kitchen helper',    'helper',   'part-time',  'MI Road',     'Jaipur', 'Rajasthan',    6000,  8000, 'monthly', 'pending',   NULL,          NULL, NULL, NULL, NULL, 3,  now() - interval '40 days'),
  ('job-3', 'emp-2', 'Delivery Driver', 'Two-wheeler',       'driver',   'full-time',  'Hinjewadi',   'Pune',   'Maharashtra', 15000, 20000, 'monthly', 'active',    ARRAY['fuel'], 18, 40, NULL, 'any', 25, now() - interval '30 days'),
  ('job-4', 'emp-2', 'Loader',          'Warehouse loader',  'helper',   'daily-wage', 'Chakan',      'Pune',   'Maharashtra',   600,   750, 'daily',   'closed',    NULL,          NULL, NULL, NULL, NULL, 9,  now() - interval '20 days'),
  ('job-5', 'emp-3', 'Guard',           'Night shift',       'security', 'full-time',  'Saket',       'Delhi',  'Delhi',       11000, 13000, 'monthly', 'draft',     NULL,          NULL, NULL, NULL, NULL, 0,  now() - interval '10 days'),
  ('job-6', 'emp-3', 'Supervisor',      'Day shift',         'security', 'full-time',  'Saket',       'Delhi',  'Delhi',       18000, 22000, 'monthly', 'filled',    NULL,          NULL, NULL, NULL, NULL, 12, now() - interval '9 days'),
  ('job-7', 'emp-4', 'Cleaner',         'Office cleaning',   'cleaner',  'part-time',  'Vijay Nagar', 'Indore', 'Madhya Pradesh', 6000, 7000, 'monthly', 'cancelled', NULL,          NULL, NULL, NULL, NULL, 1,  now() - interval '5 days');

-- The insert trigger counts these into jobs.applications_count on the source.
INSERT INTO applications (id, job_id, worker_id, status, cover_letter, expected_salary) VALUES
  ('app-1', 'job-1', 'wk-1', 'hired',       'Tandoor experience', 14000),
  ('app-2', 'job-1', 'wk-2', 'rejected',    NULL,                 NULL),
  ('app-3', 'job-3', 'wk-2', 'shortlisted', 'Own bike',           18000),
  ('app-4', 'job-3', 'wk-3', 'withdrawn',   NULL,                 NULL),
  ('app-5', 'job-4', 'wk-4', 'pending',     NULL,                 NULL);

INSERT INTO connections (id, application_id, worker_id, employer_id, status, approved_at, approved_by) VALUES
  ('conn-1', 'app-1', 'wk-1', 'emp-1', 'approved', now() - interval '45 days', 'adm-1'),
  ('conn-2', 'app-3', 'wk-2', 'emp-2', 'pending',  NULL,                      NULL);

INSERT INTO saved_jobs (worker_id, job_id) VALUES ('wk-1', 'job-3'), ('wk-3', 'job-1');
INSERT INTO reviews (reviewer_id, reviewee_id, job_id, application_id, rating, comment, review_type)
VALUES ('emp-1', 'wk-1', 'job-1', 'app-1', 5, 'Good work', 'employer_to_worker');
INSERT INTO notifications (user_id, type, title, message, is_read, metadata, data) VALUES
  ('wk-1', 'application_update', 'Hired', 'You were hired', true,  '{"job_id": "job-1"}', NULL),
  ('wk-2', 'interview_scheduled', 'Interview', 'Interview tomorrow', false, NULL, '{"interview_id": "x"}');
INSERT INTO reports (reporter_id, reported_user_id, reason, description, status)
VALUES ('wk-3', 'emp-4', 'fraud', 'Asked for a fee', 'investigating'),
       ('wk-2', 'emp-3', 'spam',  'Repeated calls',  'pending');
INSERT INTO otp_verifications (phone, otp_hash, purpose, expires_at, created_at) VALUES
  ('+910000002001', 'hash-a', 'login',        now() - interval '60 days', now() - interval '60 days'),
  ('+910000002002', 'hash-b', 'registration', now() + interval '5 minutes', now());
INSERT INTO admin_logs (admin_id, action, target_user_id, details, ip_address)
VALUES ('adm-1', 'ban_user', 'wk-4', '{"reason": "spam"}', '203.0.113.7');
INSERT INTO job_views (job_id, worker_id, viewed_at) VALUES
  ('job-1', 'wk-1', now() - interval '200 days'), ('job-1', 'wk-2', now()), ('job-3', NULL, now());
INSERT INTO application_limits (worker_id, application_date, application_count) VALUES ('wk-2', current_date, 2);
INSERT INTO job_templates (employer_id, template_name, title, description, job_type, employment_type, location, city)
VALUES ('emp-1', 'Cook template', 'Cook', 'Tandoor cook', 'cook', 'full-time', 'MI Road', 'Jaipur');
INSERT INTO referrals (referrer_id, referred_id, referral_code, status) VALUES ('wk-1', 'wk-3', 'SAMPLE01', 'pending');

-- Credits: emp-1 is clean; emp-2 has identical duplicate rows (the old race);
-- emp-3 has duplicates that disagree (keep the larger balance); emp-4 went
-- negative; one row belongs to an employer that was hard-deleted (orphan).
INSERT INTO credits (employer_id, credits_remaining, credits_used, updated_at) VALUES
  ('emp-1', 7, 3, now() - interval '3 days'),
  ('emp-2', 5, 0, now() - interval '2 days'),
  ('emp-2', 5, 0, now() - interval '2 days'),
  ('emp-3', 3, 1, now() - interval '9 days'),
  ('emp-3', 8, 2, now() - interval '1 day'),
  ('emp-4', -2, 2, now()),
  ('ghost-employer', 4, 0, now() - interval '70 days');

-- Payment statuses: 'success' was never canonical (becomes failed), NULL becomes pending.
INSERT INTO credit_transactions (employer_id, amount, credits, razorpay_order_id, razorpay_payment_id, status, created_at) VALUES
  ('emp-1', 499, 10, 'order_s_1', 'pay_s_1', 'completed', now() - interval '40 days'),
  ('emp-2', 199,  5, 'order_s_2', 'pay_s_2', 'completed', now() - interval '35 days'),
  ('emp-2', 199,  5, 'order_s_3', NULL,      'pending',   now() - interval '1 day'),
  ('emp-3', 999, 20, 'order_s_4', NULL,      'success',   now() - interval '8 days'),
  ('emp-3', 499, 10, 'order_s_5', NULL,      NULL,        now() - interval '7 days'),
  ('emp-4',  99,  1, 'order_s_6', NULL,      'failed',    now() - interval '6 days');

INSERT INTO subscriptions (employer_id, plan, credits_per_month, max_active_jobs, price, status, expires_at) VALUES
  ('emp-1', 'starter', 5, 2, 0,   'active', now() + interval '10 days'),
  ('emp-2', 'growth', 30, 10, 1999, 'trial', now() + interval '3 days');

-- Interview statuses the frontend used as synonyms, plus one unknown value and one orphan.
INSERT INTO scheduled_interviews (application_id, worker_id, employer_id, job_id, interview_type, scheduled_at, status) VALUES
  ('app-1', 'wk-1', 'emp-1', 'job-1', 'in-person', now() - interval '46 days', 'completed'),
  ('app-3', 'wk-2', 'emp-2', 'job-3', 'call',      now() + interval '1 day',   'upcoming'),
  ('app-3', 'wk-2', 'emp-2', 'job-3', 'video',     now() + interval '2 days',  'confirmed'),
  ('app-5', 'wk-4', 'emp-2', 'job-4', 'call',      now() + interval '3 days',  'rescheduled'),
  (NULL,    'ghost-worker', 'emp-2', NULL, 'call', now() - interval '80 days', 'scheduled');

INSERT INTO job_alert_preferences (worker_id, categories, cities, frequency) VALUES ('wk-1', ARRAY['cook'], ARRAY['Jaipur'], 'daily');
INSERT INTO worker_boosts (worker_id, boost_type, status) VALUES ('wk-1', 'profile_highlight', 'active');
