-- migrate:up
-- One scheduled interview per application at a time (QE-04, E-08). The API answers INTERVIEW_ALREADY_SCHEDULED; this
-- index is what holds under concurrent bookings. Once the earlier interview is completed, cancelled or marked
-- no-show, the application can be booked again.
-- Existing duplicates would make the index fail, so the older ones are cancelled first, keeping the latest booking
-- (the one the employer made last); each change is logged in migration_audit.normalized_values. Cancelling here refunds nothing, as for any cancellation since CONTRACTS A21.
WITH cancelled AS (
  UPDATE public.scheduled_interviews si
     SET status = 'cancelled', updated_at = pg_catalog.now()
   WHERE si.status = 'scheduled'
     AND si.application_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.scheduled_interviews newer
                  WHERE newer.application_id = si.application_id AND newer.status = 'scheduled'
                    AND (coalesce(newer.created_at, 'epoch'::timestamptz), newer.id) > (coalesce(si.created_at, 'epoch'::timestamptz), si.id))
  RETURNING si.id
)
INSERT INTO migration_audit.normalized_values (migration, table_name, row_id, column_name, old_value, new_value)
SELECT 'one_open_interview_per_application', 'scheduled_interviews', c.id::text, 'status', 'scheduled', 'cancelled' FROM cancelled c;

CREATE UNIQUE INDEX IF NOT EXISTS uq_scheduled_interviews_open_per_application
  ON public.scheduled_interviews (application_id) WHERE status = 'scheduled';

-- migrate:down
-- The cancelled duplicates stay cancelled: they were never refunded and cannot be told apart from ordinary cancellations.
DROP INDEX IF EXISTS public.uq_scheduled_interviews_open_per_application;
