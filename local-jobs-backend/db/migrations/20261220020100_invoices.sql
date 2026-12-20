-- migrate:up

-- One counter row per Indian financial year (April to March). Incrementing it takes the row lock
-- until the issuing transaction ends, so numbers are sequential and gap-free.
CREATE TABLE IF NOT EXISTS public.invoice_counters (
  financial_year text    PRIMARY KEY,
  last_number    integer NOT NULL DEFAULT 0 CHECK (last_number >= 0)
);

-- Prices are GST-inclusive; the split is computed by the API (platform/invoices/tax.ts) and the
-- CHECKs below make an inexact or mixed CGST/SGST/IGST invoice impossible.
CREATE TABLE IF NOT EXISTS public.invoices (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no            text        NOT NULL UNIQUE,
  employer_id           text        NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  credit_transaction_id uuid        NOT NULL UNIQUE REFERENCES public.credit_transactions(id) ON DELETE RESTRICT,
  plan                  text,
  credits               integer     NOT NULL DEFAULT 0 CHECK (credits >= 0),
  taxable_paise         integer     NOT NULL CHECK (taxable_paise >= 0),
  cgst_paise            integer     NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
  sgst_paise            integer     NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
  igst_paise            integer     NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
  total_paise           integer     NOT NULL CHECK (total_paise >= 0),
  place_of_supply_state text,
  buyer_gstin           text,
  buyer_name            text        NOT NULL,
  issued_at             timestamptz NOT NULL DEFAULT now(),
  -- Private Cloudinary reference ('cld:<public_id>'); null until the generate-invoice-pdf job ran.
  pdf_url               text,
  CONSTRAINT invoices_sum_exact CHECK (taxable_paise + cgst_paise + sgst_paise + igst_paise = total_paise),
  CONSTRAINT invoices_one_tax_regime CHECK (igst_paise = 0 OR (cgst_paise = 0 AND sgst_paise = 0))
);
CREATE INDEX IF NOT EXISTS idx_invoices_employer_issued ON public.invoices (employer_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_pdf_pending ON public.invoices (issued_at) WHERE pdf_url IS NULL;

-- Issues the invoice for a completed credit transaction, once: a second call returns the same id.
-- Call it in the transaction that completes the payment.
CREATE OR REPLACE FUNCTION public.issue_invoice(
  p_credit_transaction_id uuid,
  p_taxable_paise integer,
  p_cgst_paise integer,
  p_sgst_paise integer,
  p_igst_paise integer,
  p_place_of_supply_state text,
  p_buyer_gstin text,
  p_buyer_name text,
  p_issued_at timestamptz DEFAULT now()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_tx public.credit_transactions%ROWTYPE;
  v_id uuid;
  v_ist timestamp := p_issued_at AT TIME ZONE 'Asia/Kolkata';
  v_start integer;
  v_fy text;
  v_number integer;
BEGIN
  SELECT * INTO v_tx FROM public.credit_transactions WHERE id = p_credit_transaction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  SELECT i.id INTO v_id FROM public.invoices i WHERE i.credit_transaction_id = v_tx.id;
  IF FOUND THEN
    RETURN v_id;
  END IF;

  -- An invoice exists only for money actually received, and its parts must add up to that amount.
  IF v_tx.status <> 'completed'
     OR p_taxable_paise + p_cgst_paise + p_sgst_paise + p_igst_paise <> round(v_tx.amount * 100) THEN
    RAISE EXCEPTION 'PAYMENT_INVALID';
  END IF;

  v_start := CASE WHEN extract(month FROM v_ist) >= 4 THEN extract(year FROM v_ist) ELSE extract(year FROM v_ist) - 1 END;
  v_fy := v_start || '-' || lpad(((v_start + 1) % 100)::text, 2, '0');

  INSERT INTO public.invoice_counters AS c (financial_year, last_number)
  VALUES (v_fy, 1)
  ON CONFLICT (financial_year) DO UPDATE SET last_number = c.last_number + 1
  RETURNING c.last_number INTO v_number;

  INSERT INTO public.invoices (
    invoice_no, employer_id, credit_transaction_id, plan, credits,
    taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise,
    place_of_supply_state, buyer_gstin, buyer_name, issued_at)
  VALUES (
    'LJ/' || v_fy || '/' || lpad(v_number::text, 6, '0'), v_tx.employer_id, v_tx.id, v_tx.plan, v_tx.credits,
    p_taxable_paise, p_cgst_paise, p_sgst_paise, p_igst_paise,
    p_taxable_paise + p_cgst_paise + p_sgst_paise + p_igst_paise,
    p_place_of_supply_state, p_buyer_gstin, p_buyer_name, p_issued_at)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.issue_invoice(uuid, integer, integer, integer, integer, text, text, text, timestamptz) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.issue_invoice(uuid, integer, integer, integer, integer, text, text, text, timestamptz) TO localjobs_app;
  END IF;
END $$;

-- migrate:down
DROP FUNCTION IF EXISTS public.issue_invoice(uuid, integer, integer, integer, integer, text, text, text, timestamptz);
DROP TABLE IF EXISTS public.invoices;
DROP TABLE IF EXISTS public.invoice_counters;
