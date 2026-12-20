import { z } from 'zod';
import { idParam, optionalText } from '../../platform/http/validate';

/** The review type and application are derived on the server from the hire relationship. */
export const createReviewBody = z.object({
  reviewee_id: idParam,
  job_id: idParam,
  rating: z.coerce.number().int().min(1).max(5),
  comment: optionalText(1000),
});
export type CreateReviewInput = z.infer<typeof createReviewBody>;

export const workerParams = z.object({ workerId: idParam });
export const employerParams = z.object({ employerId: idParam });
