import { z } from 'zod';
import { REJECTION_REASONS } from '../../domain/rejection-reasons';
import { jobContentShape } from '../jobs/schemas';
import { idParam, optionalText } from '../../platform/http/validate';

export const applicationParams = z.object({ applicationId: idParam });
export const interviewParams = z.object({ interviewId: idParam });
export const inviteParams = z.object({ inviteId: idParam });
export const jobWorkerParams = z.object({ jobId: idParam, workerId: idParam });

/** Taking something away always carries a preset the affected person reads in their own language, plus an optional note. */
export const reasonedBody = z.object({ reason_code: z.enum(REJECTION_REASONS), note: optionalText(500) });
export type ReasonedInput = z.infer<typeof reasonedBody>;

/** Putting something back needs no reason, only an optional note for the audit row. */
export const noteBody = z.object({ note: optionalText(500) });
export type NoteInput = z.infer<typeof noteBody>;

export const EDITABLE_FIELDS = ['title', 'description', 'salary_min', 'salary_max', 'contact_phone', 'contact_email', 'contact_person'] as const;

/** An admin correction: only the wording, pay and contact fields, and always with a reason. */
export const editJobBody = z
  .object({
    title: jobContentShape.title.optional(),
    description: jobContentShape.description.optional(),
    salary_min: jobContentShape.salary_min,
    salary_max: jobContentShape.salary_max,
    contact_phone: jobContentShape.contact_phone,
    contact_email: jobContentShape.contact_email,
    contact_person: optionalText(100),
    reason: z.string().trim().min(1, 'Give a reason for the change').max(500),
  })
  .strict()
  .refine(body => EDITABLE_FIELDS.some(field => body[field] !== undefined), { message: 'Change at least one field', path: ['title'] });
export type EditJobInput = z.infer<typeof editJobBody>;

export const excludeMatchBody = reasonedBody.extend({ worker_id: idParam });
export type ExcludeMatchInput = z.infer<typeof excludeMatchBody>;
