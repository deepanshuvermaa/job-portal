-- Rehearsal only: what the migrations must have done to sample_data.sql.
-- Run against the target after the full `dbmate up` (mask approved).

DO $$
BEGIN
  -- Legacy job statuses.
  ASSERT (SELECT status FROM public.jobs WHERE id = 'job-2') = 'draft', 'pending job not moved to draft';
  ASSERT (SELECT status FROM public.jobs WHERE id = 'job-3') = 'open', 'active job not moved to open';
  ASSERT (SELECT applications_count FROM public.jobs WHERE id = 'job-1') = 2, 'restore double-counted applications';

  -- Payments: unknown statuses never become credits.
  ASSERT (SELECT status FROM public.credit_transactions WHERE razorpay_order_id = 'order_s_4') = 'failed';
  ASSERT (SELECT status FROM public.credit_transactions WHERE razorpay_order_id = 'order_s_5') = 'pending';
  ASSERT (SELECT status FROM public.subscriptions WHERE employer_id = 'emp-2') = 'expired';

  -- Interviews: synonyms become scheduled, the unknown value cancelled. app-3 then holds two open interviews
  -- (upcoming + confirmed); one_open_interview_per_application keeps the latest and cancels the other.
  ASSERT (SELECT count(*) FROM public.scheduled_interviews WHERE status = 'scheduled') = 2, 'expected 2 open interviews';
  ASSERT (SELECT count(*) FROM public.scheduled_interviews WHERE status = 'cancelled') = 2, 'expected 2 cancelled interviews';
  ASSERT (SELECT count(*) FROM public.scheduled_interviews WHERE application_id = 'app-3' AND status = 'scheduled') = 1,
    'app-3 still has more than one open interview';

  -- Credits: one row per employer, the larger duplicate kept, never negative.
  ASSERT (SELECT count(*) FROM public.credits WHERE employer_id = 'emp-2') = 1;
  ASSERT (SELECT credits_remaining FROM public.credits WHERE employer_id = 'emp-2') = 5;
  ASSERT (SELECT credits_remaining || '/' || credits_used FROM public.credits WHERE employer_id = 'emp-3') = '8/2';
  ASSERT (SELECT credits_remaining FROM public.credits WHERE employer_id = 'emp-4') = 0;
  ASSERT (SELECT count(*) FROM migration_audit.removed_rows WHERE table_name = 'credits') = 2;

  -- Opening balances make the ledger match from day one.
  ASSERT (SELECT string_agg(employer_id || '=' || delta, ',' ORDER BY employer_id)
            FROM public.credit_ledger WHERE reason = 'opening_balance') = 'emp-1=7,emp-2=5,emp-3=8';

  -- Orphans are kept and reported, not deleted.
  ASSERT (SELECT NOT convalidated FROM pg_constraint WHERE conname = 'credits_employer_id_fkey');
  ASSERT (SELECT NOT convalidated FROM pg_constraint WHERE conname = 'scheduled_interviews_worker_id_fkey');
  ASSERT (SELECT convalidated FROM pg_constraint WHERE conname = 'credit_transactions_employer_id_fkey');

  -- Aadhaar: only the last four digits remain, and the approval is on record.
  ASSERT (SELECT string_agg(user_id || '=' || COALESCE(aadhaar_last4, '-'), ',' ORDER BY user_id)
            FROM public.worker_profiles) = 'wk-1=8901,wk-2=3333,wk-3=4567,wk-4=-';
  ASSERT (SELECT count(*) FROM public.worker_profiles WHERE aadhaar_number IS NOT NULL) = 0;
  ASSERT (SELECT approved_by FROM migration_audit.approvals WHERE name = 'mask_aadhaar') = 'rehearsal';
END $$;
