-- migrate:up
-- A no-show is always recorded inside the 48-hour window (RV-03). The monthly refund cap is checked only when a
-- refund is actually due, so an employer who used both refunds can still report a no-show that would refund nothing,
-- and a capped one is recorded with refunded = false. refund_skipped says why no credit came back:
-- 'monthly_limit', 'nothing_paid' (free unlock, or never paid for) or 'already_refunded' (this worker's credit was
-- refunded before). The return type differs from mark_no_show(), and CREATE OR REPLACE cannot change one, so this is a
-- new function, report_no_show(); mark_no_show() is dropped because nothing calls it any more. (An earlier migration
-- that is re-run just recreates it, which is harmless.)
CREATE OR REPLACE FUNCTION public.report_no_show(p_interview_id uuid, p_employer_id text)
RETURNS TABLE (refunded boolean, refund_skipped text, worker_id text, job_id text)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_i public.scheduled_interviews%ROWTYPE;
  v_month_start timestamptz := date_trunc('month', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  v_legacy boolean;
  v_paid boolean;
  v_done boolean;
  v_skip text;
BEGIN
  SELECT * INTO v_i FROM public.scheduled_interviews WHERE id = p_interview_id AND employer_id = p_employer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_i.status = 'no-show' THEN
    RETURN QUERY SELECT false,
      CASE WHEN EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason = 'no_show_refund' AND ref_id = v_i.id::text)
           THEN 'already_refunded' END,
      v_i.worker_id, v_i.job_id;
    RETURN;
  END IF;
  IF v_i.status <> 'scheduled' THEN RAISE EXCEPTION 'INTERVIEW_CLOSED'; END IF;
  IF pg_catalog.now() < v_i.scheduled_at OR pg_catalog.now() > v_i.scheduled_at + interval '48 hours' THEN
    RAISE EXCEPTION 'NO_SHOW_WINDOW';
  END IF;

  PERFORM 1 FROM public.credits WHERE employer_id = p_employer_id FOR UPDATE;
  UPDATE public.scheduled_interviews SET status = 'no-show' WHERE id = v_i.id;

  -- An interview paid on its own (interview_spend, before A21) is refunded on its own. Otherwise the credit that
  -- unlocked this worker comes back, once: no earlier no-show of this pair may have refunded it already.
  v_legacy := EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason = 'interview_spend' AND ref_id = v_i.id::text);
  v_paid := v_legacy
    OR EXISTS (SELECT 1 FROM public.credit_ledger
                WHERE employer_id = v_i.employer_id AND reason = 'contact_unlock' AND ref_id = v_i.employer_id || ':' || v_i.worker_id);
  v_done := EXISTS (SELECT 1 FROM public.credit_ledger WHERE reason IN ('interview_refund', 'no_show_refund') AND ref_id = v_i.id::text)
    OR (NOT v_legacy
        AND EXISTS (SELECT 1 FROM public.credit_ledger l
                      JOIN public.scheduled_interviews s ON s.id::text = l.ref_id
                     WHERE l.reason = 'no_show_refund' AND s.employer_id = v_i.employer_id AND s.worker_id = v_i.worker_id
                       AND NOT EXISTS (SELECT 1 FROM public.credit_ledger x WHERE x.reason = 'interview_spend' AND x.ref_id = l.ref_id)));
  IF NOT v_paid THEN
    v_skip := 'nothing_paid';
  ELSIF v_done THEN
    v_skip := 'already_refunded';
  ELSIF (SELECT count(*) FROM public.credit_ledger
          WHERE employer_id = p_employer_id AND reason = 'no_show_refund' AND created_at >= v_month_start) >= 2 THEN
    v_skip := 'monthly_limit';
  ELSE
    PERFORM public.refund_credit(v_i.employer_id, 'no_show_refund', v_i.id::text);
  END IF;
  RETURN QUERY SELECT v_skip IS NULL, v_skip, v_i.worker_id, v_i.job_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.report_no_show(uuid, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.report_no_show(uuid, text) TO localjobs_app;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.mark_no_show(uuid, text);

-- migrate:down
-- Restores the previous rule: the monthly cap is checked first and refuses the no-show itself.
DROP FUNCTION IF EXISTS public.report_no_show(uuid, text);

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
