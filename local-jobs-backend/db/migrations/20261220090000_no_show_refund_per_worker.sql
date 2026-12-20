-- migrate:up
-- Booking an interview now unlocks the worker's contact (unlock_contact, reason contact_unlock), so the
-- credit buys the contact and cancelling refunds nothing (CONTRACTS A21). A no-show still earns the credit
-- back, but only once per worker and within the existing 2-a-month cap: otherwise "book, wait, report a
-- no-show" would hand out contacts for free. Interviews paid the old way (interview_spend) keep their refund.
CREATE OR REPLACE FUNCTION public.mark_no_show(p_interview_id uuid, p_employer_id text)
RETURNS TABLE (refunded boolean, worker_id text, job_id text)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_i public.scheduled_interviews%ROWTYPE;
  v_month_start timestamptz := date_trunc('month', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  v_legacy boolean;
  v_unlock boolean;
  v_refund boolean;
BEGIN
  SELECT * INTO v_i FROM public.scheduled_interviews WHERE id = p_interview_id AND employer_id = p_employer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_i.status = 'no-show' THEN
    RETURN QUERY SELECT false, v_i.worker_id, v_i.job_id;
    RETURN;
  END IF;
  IF v_i.status <> 'scheduled' THEN RAISE EXCEPTION 'INTERVIEW_CLOSED'; END IF;
  IF pg_catalog.now() < v_i.scheduled_at OR pg_catalog.now() > v_i.scheduled_at + interval '48 hours' THEN
    RAISE EXCEPTION 'NO_SHOW_WINDOW';
  END IF;

  PERFORM 1 FROM public.credits WHERE employer_id = p_employer_id FOR UPDATE;
  IF (SELECT count(*) FROM public.credit_ledger
       WHERE employer_id = p_employer_id AND reason = 'no_show_refund' AND created_at >= v_month_start) >= 2 THEN
    RAISE EXCEPTION 'NO_SHOW_LIMIT';
  END IF;

  UPDATE public.scheduled_interviews SET status = 'no-show' WHERE id = v_i.id;
  -- An interview paid on its own (interview_spend, before A21) is refunded on its own. Otherwise the credit that
  -- unlocked this worker comes back, once: no earlier no-show of this pair may have refunded it already.
  v_legacy := EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason = 'interview_spend' AND ref_id = v_i.id::text);
  v_unlock := NOT v_legacy
    AND EXISTS (SELECT 1 FROM public.credit_ledger
                 WHERE employer_id = v_i.employer_id AND reason = 'contact_unlock' AND ref_id = v_i.employer_id || ':' || v_i.worker_id)
    AND NOT EXISTS (SELECT 1 FROM public.credit_ledger l
                      JOIN public.scheduled_interviews s ON s.id::text = l.ref_id
                     WHERE l.reason = 'no_show_refund' AND s.employer_id = v_i.employer_id AND s.worker_id = v_i.worker_id
                       AND NOT EXISTS (SELECT 1 FROM public.credit_ledger x WHERE x.reason = 'interview_spend' AND x.ref_id = l.ref_id));
  v_refund := (v_legacy OR v_unlock)
    AND NOT EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason IN ('interview_refund', 'no_show_refund') AND ref_id = v_i.id::text);
  IF v_refund THEN
    PERFORM public.refund_credit(v_i.employer_id, 'no_show_refund', v_i.id::text);
  END IF;
  RETURN QUERY SELECT v_refund, v_i.worker_id, v_i.job_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mark_no_show(uuid, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.mark_no_show(uuid, text) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
-- Restores the Wave 2 rule: refund only interviews paid with interview_spend.
CREATE OR REPLACE FUNCTION public.mark_no_show(p_interview_id uuid, p_employer_id text)
RETURNS TABLE (refunded boolean, worker_id text, job_id text)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_i public.scheduled_interviews%ROWTYPE;
  v_month_start timestamptz := date_trunc('month', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  v_refund boolean;
BEGIN
  SELECT * INTO v_i FROM public.scheduled_interviews WHERE id = p_interview_id AND employer_id = p_employer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_i.status = 'no-show' THEN
    RETURN QUERY SELECT false, v_i.worker_id, v_i.job_id;
    RETURN;
  END IF;
  IF v_i.status <> 'scheduled' THEN RAISE EXCEPTION 'INTERVIEW_CLOSED'; END IF;
  IF pg_catalog.now() < v_i.scheduled_at OR pg_catalog.now() > v_i.scheduled_at + interval '48 hours' THEN
    RAISE EXCEPTION 'NO_SHOW_WINDOW';
  END IF;
  PERFORM 1 FROM public.credits WHERE employer_id = p_employer_id FOR UPDATE;
  IF (SELECT count(*) FROM public.credit_ledger
       WHERE employer_id = p_employer_id AND reason = 'no_show_refund' AND created_at >= v_month_start) >= 2 THEN
    RAISE EXCEPTION 'NO_SHOW_LIMIT';
  END IF;
  UPDATE public.scheduled_interviews SET status = 'no-show' WHERE id = v_i.id;
  v_refund := EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason = 'interview_spend' AND ref_id = v_i.id::text)
    AND NOT EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason IN ('interview_refund', 'no_show_refund') AND ref_id = v_i.id::text);
  IF v_refund THEN
    PERFORM public.refund_credit(v_i.employer_id, 'no_show_refund', v_i.id::text);
  END IF;
  RETURN QUERY SELECT v_refund, v_i.worker_id, v_i.job_id;
END;
$$;
