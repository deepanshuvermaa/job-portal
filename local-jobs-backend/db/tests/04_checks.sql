-- Every vocabulary CHECK rejects a bad value, and the uniqueness rules hold.
-- Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES
  ('emp-k', '+910000000301', 'employer'),
  ('w-k',   '+910000000302', 'worker');
INSERT INTO public.worker_profiles (user_id, full_name) VALUES ('w-k', 'Test Worker');
INSERT INTO public.employer_profiles (user_id, business_name) VALUES ('emp-k', 'Test Shop');
-- No status given: a new job must wait for moderation, not go live.
INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city)
VALUES ('job-k', 'emp-k', 'Cook', 'Day shift', 'cook', 'full-time', 'Sector 5', 'Jaipur');
INSERT INTO public.applications (id, job_id, worker_id) VALUES ('app-k', 'job-k', 'w-k');
INSERT INTO public.connections (id, application_id, worker_id, employer_id) VALUES ('conn-k', 'app-k', 'w-k', 'emp-k');
INSERT INTO public.credit_transactions (employer_id, amount, credits, razorpay_order_id, razorpay_payment_id)
VALUES ('emp-k', 99, 1, 'order_k', 'pay_k');
INSERT INTO public.subscriptions (employer_id, plan, credits_per_month, max_active_jobs, price, razorpay_order_id)
VALUES ('emp-k', 'growth', 30, 10, 1999, 'order_k_plan');
INSERT INTO public.scheduled_interviews (worker_id, employer_id, application_id, job_id, interview_type, scheduled_at)
VALUES ('w-k', 'emp-k', 'app-k', 'job-k', 'call', now() + interval '1 day');
INSERT INTO public.reports (id, reporter_id, reported_user_id, reason, description)
VALUES ('rep-k', 'w-k', 'emp-k', 'spam', 'test');

DO $$
BEGIN
  ASSERT (SELECT status FROM public.jobs WHERE id = 'job-k') = 'draft', 'jobs.status default is not draft';
  ASSERT (SELECT status FROM public.subscriptions WHERE razorpay_order_id = 'order_k_plan') = 'pending';
  ASSERT (SELECT status FROM public.credit_transactions WHERE razorpay_order_id = 'order_k') = 'pending';
END $$;

SELECT pg_temp.expect_error($q$UPDATE public.users SET role = 'superadmin' WHERE id = 'w-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.worker_profiles SET verification_status = 'verified' WHERE user_id = 'w-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.employer_profiles SET verification_status = 'verified' WHERE user_id = 'emp-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.jobs SET status = 'pending' WHERE id = 'job-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.jobs SET status = 'active' WHERE id = 'job-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.jobs SET status = 'rejected' WHERE id = 'job-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.applications SET status = 'sent' WHERE id = 'app-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.connections SET status = 'maybe' WHERE id = 'conn-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.credit_transactions SET status = 'success' WHERE razorpay_order_id = 'order_k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.subscriptions SET status = 'paused' WHERE razorpay_order_id = 'order_k_plan'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.scheduled_interviews SET status = 'upcoming' WHERE worker_id = 'w-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.reports SET status = 'closed' WHERE id = 'rep-k'$q$, '23514');

-- A CHECK alone lets NULL through; NOT NULL closes that gap.
SELECT pg_temp.expect_error($q$UPDATE public.jobs SET status = NULL WHERE id = 'job-k'$q$, '23502');
SELECT pg_temp.expect_error($q$UPDATE public.applications SET status = NULL WHERE id = 'app-k'$q$, '23502');
SELECT pg_temp.expect_error($q$UPDATE public.worker_profiles SET verification_status = NULL WHERE user_id = 'w-k'$q$, '23502');

-- Every canonical value is accepted.
UPDATE public.reports SET status = 'reviewed' WHERE id = 'rep-k';
DO $$
DECLARE
  s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['open', 'closed', 'filled', 'cancelled', 'draft'] LOOP
    UPDATE public.jobs SET status = s WHERE id = 'job-k';
  END LOOP;
END $$;
UPDATE public.applications SET status = 'withdrawn' WHERE id = 'app-k';
UPDATE public.scheduled_interviews SET status = 'no-show' WHERE worker_id = 'w-k';

-- One balance row per employer; each Razorpay order and payment at most once.
INSERT INTO public.credits (employer_id) VALUES ('emp-k');
SELECT pg_temp.expect_error($q$INSERT INTO public.credits (employer_id) VALUES ('emp-k')$q$, '23505');
SELECT pg_temp.expect_error($q$INSERT INTO public.credit_transactions (employer_id, amount, credits, razorpay_order_id) VALUES ('emp-k', 1, 1, 'order_k')$q$, '23505');
SELECT pg_temp.expect_error($q$INSERT INTO public.credit_transactions (employer_id, amount, credits, razorpay_order_id, razorpay_payment_id) VALUES ('emp-k', 1, 1, 'order_k2', 'pay_k')$q$, '23505');
SELECT pg_temp.expect_error($q$INSERT INTO public.subscriptions (employer_id, plan, credits_per_month, max_active_jobs, price, razorpay_order_id) VALUES ('emp-k', 'growth', 30, 10, 1999, 'order_k_plan')$q$, '23505');
SELECT pg_temp.expect_error($q$INSERT INTO public.credit_transactions (employer_id, amount, credits, razorpay_order_id) VALUES ('emp-k', 1, -5, 'order_k3')$q$, '23514');

-- Aadhaar: four digits only, and never the full number.
UPDATE public.worker_profiles SET aadhaar_last4 = '1234' WHERE user_id = 'w-k';
SELECT pg_temp.expect_error($q$UPDATE public.worker_profiles SET aadhaar_last4 = '12a4' WHERE user_id = 'w-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.worker_profiles SET aadhaar_last4 = '123456789012' WHERE user_id = 'w-k'$q$, '23514');
SELECT pg_temp.expect_error($q$UPDATE public.worker_profiles SET aadhaar_number = '123456789012' WHERE user_id = 'w-k'$q$, '23514');

-- Phase 1 tables now reject rows for users that do not exist.
SELECT pg_temp.expect_error($q$INSERT INTO public.credits (employer_id) VALUES ('nobody')$q$, '23503');
SELECT pg_temp.expect_error($q$INSERT INTO public.scheduled_interviews (worker_id, employer_id, interview_type, scheduled_at) VALUES ('nobody', 'emp-k', 'call', now())$q$, '23503');

ROLLBACK;
