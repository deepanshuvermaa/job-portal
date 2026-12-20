-- migrate:up
-- Admin "User 360" controls (CONTRACTS A29): suspend an employer's posting, revoke a contact unlock, keep admin notes.

-- Set while an admin has suspended the employer's posting. Their jobs leave every worker-facing read through
-- employer_in_good_standing(), and creating or reopening a job is refused. Clearing it brings the jobs back.
ALTER TABLE public.employer_profiles ADD COLUMN IF NOT EXISTS posting_suspended_at timestamptz;

-- A revoked unlock stays as a row, so the employer cannot buy or get the same contact again by asking twice.
ALTER TABLE public.contact_unlocks ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
ALTER TABLE public.contact_unlocks ADD COLUMN IF NOT EXISTS revoked_by text REFERENCES public.users(id) ON DELETE SET NULL;

-- Free text only admins read. Erased with the person (accounts anonymise), never shown to the user.
CREATE TABLE IF NOT EXISTS public.admin_user_notes (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    text        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  admin_id   text        REFERENCES public.users(id) ON DELETE SET NULL,
  note       text        NOT NULL CHECK (char_length(btrim(note)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_user_notes_user_created ON public.admin_user_notes (user_id, created_at DESC);

-- Same body as 20261220160000 (no SET search_path, on purpose: it runs once per feed row) plus the suspension.
CREATE OR REPLACE FUNCTION public.employer_in_good_standing(p_employer_id text)
RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
  SELECT p_employer_id IS NULL OR EXISTS (
    SELECT 1
      FROM public.users u
      LEFT JOIN public.employer_profiles ep ON ep.user_id = u.id
     WHERE u.id = p_employer_id
       AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL
       AND coalesce(ep.verification_status, 'pending') <> 'rejected'
       AND ep.posting_suspended_at IS NULL
  )
$$;

-- Same as 20261220180000 except that a revoked pair raises CONTACT_REVOKED instead of answering "already".
CREATE OR REPLACE FUNCTION public.unlock_contact(
  p_employer_id text,
  p_worker_id text,
  p_application_id text DEFAULT NULL,
  p_daily_limit integer DEFAULT 50,
  p_unlinked_daily_limit integer DEFAULT 10
)
RETURNS TABLE (unlock_id uuid, already boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_day_start timestamptz;
  v_paid boolean := public.employer_payments_enabled();
  v_link text;
  v_revoked boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('contact_unlock:' || p_employer_id, 0));

  SELECT cu.id, cu.revoked_at IS NOT NULL INTO v_id, v_revoked
    FROM public.contact_unlocks cu
   WHERE cu.employer_id = p_employer_id AND cu.worker_id = p_worker_id;
  IF FOUND THEN
    IF v_revoked THEN RAISE EXCEPTION 'CONTACT_REVOKED'; END IF;
    RETURN QUERY SELECT v_id, true;
    RETURN;
  END IF;

  -- The daily cap is an abuse guard, so it applies in free mode too.
  v_day_start := date_trunc('day', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  IF (SELECT count(*) FROM public.contact_unlocks cu
       WHERE cu.employer_id = p_employer_id AND cu.created_at >= v_day_start) >= p_daily_limit THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  IF NOT v_paid THEN
    SELECT a.id INTO v_link
      FROM public.applications a
      JOIN public.jobs j ON j.id = a.job_id
     WHERE a.worker_id = p_worker_id AND j.employer_id = p_employer_id AND a.status <> 'withdrawn'
     ORDER BY coalesce(a.id = p_application_id, false) DESC, a.applied_at DESC
     LIMIT 1;
    IF v_link IS NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.employer_profiles ep
                      WHERE ep.user_id = p_employer_id AND ep.verification_status = 'approved') THEN
        RAISE EXCEPTION 'VERIFICATION_REQUIRED';
      END IF;
      IF (SELECT count(*) FROM public.contact_unlocks cu
           WHERE cu.employer_id = p_employer_id AND cu.created_at >= v_day_start
             AND cu.application_id IS NULL AND NOT cu.paid) >= p_unlinked_daily_limit THEN
        RAISE EXCEPTION 'RATE_LIMITED';
      END IF;
    END IF;
  ELSE
    PERFORM public.spend_credit(p_employer_id, 'contact_unlock', p_employer_id || ':' || p_worker_id);
  END IF;

  INSERT INTO public.contact_unlocks (employer_id, worker_id, application_id, credits_spent, paid)
  VALUES (p_employer_id, p_worker_id, coalesce(p_application_id, v_link), CASE WHEN v_paid THEN 1 ELSE 0 END, v_paid)
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, false;
END;
$$;

-- migrate:down
CREATE OR REPLACE FUNCTION public.employer_in_good_standing(p_employer_id text)
RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
  SELECT p_employer_id IS NULL OR EXISTS (
    SELECT 1
      FROM public.users u
      LEFT JOIN public.employer_profiles ep ON ep.user_id = u.id
     WHERE u.id = p_employer_id
       AND u.is_active IS NOT FALSE AND u.deleted_at IS NULL
       AND coalesce(ep.verification_status, 'pending') <> 'rejected'
  )
$$;

CREATE OR REPLACE FUNCTION public.unlock_contact(
  p_employer_id text,
  p_worker_id text,
  p_application_id text DEFAULT NULL,
  p_daily_limit integer DEFAULT 50,
  p_unlinked_daily_limit integer DEFAULT 10
)
RETURNS TABLE (unlock_id uuid, already boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_day_start timestamptz;
  v_paid boolean := public.employer_payments_enabled();
  v_link text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('contact_unlock:' || p_employer_id, 0));

  SELECT cu.id INTO v_id
    FROM public.contact_unlocks cu
   WHERE cu.employer_id = p_employer_id AND cu.worker_id = p_worker_id;
  IF FOUND THEN
    RETURN QUERY SELECT v_id, true;
    RETURN;
  END IF;

  -- The daily cap is an abuse guard, so it applies in free mode too.
  v_day_start := date_trunc('day', pg_catalog.now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  IF (SELECT count(*) FROM public.contact_unlocks cu
       WHERE cu.employer_id = p_employer_id AND cu.created_at >= v_day_start) >= p_daily_limit THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  IF NOT v_paid THEN
    SELECT a.id INTO v_link
      FROM public.applications a
      JOIN public.jobs j ON j.id = a.job_id
     WHERE a.worker_id = p_worker_id AND j.employer_id = p_employer_id AND a.status <> 'withdrawn'
     ORDER BY coalesce(a.id = p_application_id, false) DESC, a.applied_at DESC
     LIMIT 1;
    IF v_link IS NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.employer_profiles ep
                      WHERE ep.user_id = p_employer_id AND ep.verification_status = 'approved') THEN
        RAISE EXCEPTION 'VERIFICATION_REQUIRED';
      END IF;
      IF (SELECT count(*) FROM public.contact_unlocks cu
           WHERE cu.employer_id = p_employer_id AND cu.created_at >= v_day_start
             AND cu.application_id IS NULL AND NOT cu.paid) >= p_unlinked_daily_limit THEN
        RAISE EXCEPTION 'RATE_LIMITED';
      END IF;
    END IF;
  ELSE
    PERFORM public.spend_credit(p_employer_id, 'contact_unlock', p_employer_id || ':' || p_worker_id);
  END IF;

  INSERT INTO public.contact_unlocks (employer_id, worker_id, application_id, credits_spent, paid)
  VALUES (p_employer_id, p_worker_id, coalesce(p_application_id, v_link), CASE WHEN v_paid THEN 1 ELSE 0 END, v_paid)
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, false;
END;
$$;

DROP TABLE IF EXISTS public.admin_user_notes;
ALTER TABLE public.contact_unlocks DROP COLUMN IF EXISTS revoked_by;
ALTER TABLE public.contact_unlocks DROP COLUMN IF EXISTS revoked_at;
ALTER TABLE public.employer_profiles DROP COLUMN IF EXISTS posting_suspended_at;
