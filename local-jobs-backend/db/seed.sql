-- Demo data for local development and screenshots. Never run against production.
--
-- Everything here is invented: the names say "Demo" or "Sample", the phone numbers
-- use the unallocated +91 00000 range, and there is no Aadhaar, PAN or GST data.
-- Rerunnable: fixed ids and ON CONFLICT DO NOTHING.
--
--   psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/seed.sql

INSERT INTO public.users (id, phone, role, is_verified) VALUES
  ('demo-employer-1', '+910000000001', 'employer', true),
  ('demo-employer-2', '+910000000002', 'employer', true),
  ('demo-worker-1',   '+910000000011', 'worker',   true),
  ('demo-worker-2',   '+910000000012', 'worker',   false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.employer_profiles (user_id, business_name, business_type, city, state, industry, verification_status) VALUES
  ('demo-employer-1', 'Demo Kirana Store',  'individual', 'Jaipur', 'Rajasthan',     'Retail',    'approved'),
  ('demo-employer-2', 'Demo Logistics Co.', 'company',    'Pune',   'Maharashtra',   'Logistics', 'approved')
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.worker_profiles (user_id, full_name, city, state, skills, experience_years, minimum_salary, joining_days, verification_status) VALUES
  ('demo-worker-1', 'Demo Worker One', 'Jaipur',  'Rajasthan',     ARRAY['cooking', 'cleaning'], 3, 12000, 'immediately', 'approved'),
  ('demo-worker-2', 'Demo Worker Two', 'Lucknow', 'Uttar Pradesh', ARRAY['driving'],             1, 15000, '7',           'pending')
ON CONFLICT (user_id) DO NOTHING;

-- The Pune demo employer posts four jobs; the free limit for verified employers is three.
INSERT INTO public.subscriptions (employer_id, plan, credits_per_month, max_active_jobs, price, status)
SELECT 'demo-employer-2', 'growth', 50, 20, 1499, 'active'
 WHERE NOT EXISTS (SELECT 1 FROM public.subscriptions WHERE employer_id = 'demo-employer-2' AND status = 'active');

-- Job ids are UUIDs: a public job page (/job/<slug>-<uuid>) only resolves a UUID.
INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, state,
                         salary_min, salary_max, salary_type, required_skills, vacancies, status) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'demo-employer-1', 'Shop Helper',      'Stock shelves and serve customers.', 'helper',   'full-time',  'MI Road',        'Jaipur',  'Rajasthan',      9000, 12000, 'monthly', ARRAY['customer service'], 2, 'open'),
  ('d0000000-0000-4000-8000-000000000002', 'demo-employer-1', 'Cook',             'Lunch and dinner for a small mess.', 'cook',     'full-time',  'Malviya Nagar',  'Jaipur',  'Rajasthan',     12000, 16000, 'monthly', ARRAY['cooking'],          1, 'open'),
  ('d0000000-0000-4000-8000-000000000003', 'demo-employer-2', 'Delivery Driver',  'Two-wheeler deliveries, own licence.', 'driver', 'full-time',  'Hinjewadi',      'Pune',    'Maharashtra',   15000, 20000, 'monthly', ARRAY['driving'],          5, 'open'),
  ('d0000000-0000-4000-8000-000000000004', 'demo-employer-2', 'Warehouse Loader', 'Day shift, loading and unloading.',  'helper',   'daily-wage', 'Chakan',         'Pune',    'Maharashtra',     600,   750, 'daily',   ARRAY[]::text[],           10, 'open'),
  ('d0000000-0000-4000-8000-000000000005', 'demo-employer-2', 'Security Guard',   'Night shift at a depot.',            'security', 'full-time',  'Gomti Nagar',    'Lucknow', 'Uttar Pradesh', 11000, 13000, 'monthly', ARRAY[]::text[],            2, 'draft'),
  ('d0000000-0000-4000-8000-000000000006', 'demo-employer-1', 'Office Cleaner',   'Mornings, six days a week.',         'cleaner',  'part-time',  'Vijay Nagar',    'Indore',  'Madhya Pradesh', 6000,  8000, 'monthly', ARRAY['cleaning'],         1, 'open')
ON CONFLICT (id) DO NOTHING;

-- Clearly labelled samples, so nobody mistakes them for customer quotes.
INSERT INTO public.testimonials (id, quote, quote_hindi, author_name, author_role, author_company, display_order) VALUES
  ('00000000-0000-4000-8000-000000000001', 'Sample testimonial for local development.', 'स्थानीय विकास के लिए नमूना प्रशंसापत्र।', 'Sample Employer', 'Demo role', 'Demo Kirana Store',  1),
  ('00000000-0000-4000-8000-000000000002', 'Another sample testimonial.',               'एक और नमूना प्रशंसापत्र।',               'Sample Worker',   'Demo role', NULL,                 2)
ON CONFLICT (id) DO NOTHING;

-- Credits go through the same function the API uses, so the ledger stays consistent.
SELECT public.grant_credits('demo-employer-1', 5, 'seed', 'seed:demo-employer-1');
SELECT public.grant_credits('demo-employer-2', 5, 'seed', 'seed:demo-employer-2');
