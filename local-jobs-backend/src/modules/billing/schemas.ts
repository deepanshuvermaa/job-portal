import { z } from 'zod';

export const updateBillingBody = z
  .object({
    employer_payments_enabled: z.boolean().optional(),
    worker_payments_enabled: z.boolean().optional(),
    free_active_job_limit: z.number().int().min(1).max(100).optional(),
  })
  .strict()
  .refine(body => Object.keys(body).length > 0, 'Change at least one setting');
export type UpdateBillingInput = z.infer<typeof updateBillingBody>;
