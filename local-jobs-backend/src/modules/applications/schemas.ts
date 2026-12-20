import { z } from 'zod';
import { EMPLOYER_APPLICATION_STATUSES } from '../../domain/constants';
import { blankToNull, idParam, optionalText } from '../../platform/http/validate';

/** Matches the apply form's counter; a short note is all an employer reads. */
export const COVER_LETTER_MAX = 500;

export const applyBody = z.object({
  cover_letter: optionalText(COVER_LETTER_MAX),
  expected_salary: blankToNull(z.coerce.number().min(0).max(10_000_000).nullable()).optional(),
});
export type ApplyInput = z.infer<typeof applyBody>;

export const applicationParams = z.object({ applicationId: idParam });
export type ApplicationParams = z.infer<typeof applicationParams>;

/**
 * `withdrawn` is the worker's own action and is not accepted here. Interviews are booked through
 * POST /api/interviews/schedule; the old interview time and place fields are no longer accepted (#19).
 */
export const updateApplicationBody = z.object({
  status: z.enum(EMPLOYER_APPLICATION_STATUSES),
  employer_notes: optionalText(2000),
});
export type UpdateApplicationInput = z.infer<typeof updateApplicationBody>;

export const bulkUpdateBody = z.object({
  applicationIds: z.array(idParam).min(1).max(100),
  status: z.enum(EMPLOYER_APPLICATION_STATUSES),
  employer_notes: optionalText(2000),
});
export type BulkUpdateInput = z.infer<typeof bulkUpdateBody>;
