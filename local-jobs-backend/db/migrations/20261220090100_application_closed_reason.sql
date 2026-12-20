-- migrate:up
-- An application closed by the system (the job filled, was taken down, or lost its employer) keeps the
-- reason, so the worker sees why instead of a bare "rejected" (CONTRACTS A21).
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS closed_reason text;
ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_closed_reason_check;
ALTER TABLE public.applications ADD CONSTRAINT applications_closed_reason_check
  CHECK (closed_reason IN ('job_filled', 'job_removed', 'employer_removed'));

-- migrate:down
ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_closed_reason_check;
ALTER TABLE public.applications DROP COLUMN IF EXISTS closed_reason;
