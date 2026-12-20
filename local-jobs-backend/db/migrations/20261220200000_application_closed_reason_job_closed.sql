-- migrate:up
-- An employer closing an open job now closes its waiting applications too, with their own reason, so the
-- worker is told "the employer closed this job" instead of waiting for ever (QW-03, CONTRACTS A21).
ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_closed_reason_check;
ALTER TABLE public.applications ADD CONSTRAINT applications_closed_reason_check
  CHECK (closed_reason IN ('job_filled', 'job_removed', 'employer_removed', 'job_closed'));

-- migrate:down
-- The previous constraint has no 'job_closed'; such rows read as 'job_removed' ("no longer available"), the
-- closest earlier reason, so the old constraint can be restored.
UPDATE public.applications SET closed_reason = 'job_removed' WHERE closed_reason = 'job_closed';
ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_closed_reason_check;
ALTER TABLE public.applications ADD CONSTRAINT applications_closed_reason_check
  CHECK (closed_reason IN ('job_filled', 'job_removed', 'employer_removed'));
