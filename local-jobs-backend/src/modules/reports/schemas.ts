import { z } from 'zod';
import { REPORT_REASONS } from '../../domain/constants';
import { idParam, optionalText } from '../../platform/http/validate';

/** A few letters ("ab") tell a moderator nothing, so a description, when given, must say what happened. */
export const MIN_DESCRIPTION = 10;

export const createReportBody = z
  .object({
    reported_user_id: idParam.optional(),
    reported_job_id: idParam.optional(),
    reason: z.enum(REPORT_REASONS),
    description: optionalText(1000).refine(d => !d || d.length >= MIN_DESCRIPTION, {
      message: `Please write at least ${MIN_DESCRIPTION} characters about what happened`,
    }),
  })
  .refine(r => r.reported_user_id || r.reported_job_id, 'Choose a user or a job to report');
export type CreateReportInput = z.infer<typeof createReportBody>;
