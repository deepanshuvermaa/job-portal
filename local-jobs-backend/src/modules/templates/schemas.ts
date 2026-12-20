import { z } from 'zod';
import { idParam, requiredText } from '../../platform/http/validate';
import { jobContentShape } from '../jobs/schemas';

export const createTemplateBody = z
  .object({ template_name: requiredText(100), ...jobContentShape })
  .refine(t => t.salary_min == null || t.salary_max == null || t.salary_min <= t.salary_max, {
    message: 'Minimum salary cannot be more than maximum salary',
    path: ['salary_min'],
  });
export type CreateTemplateInput = z.infer<typeof createTemplateBody>;

export const templateParams = z.object({ templateId: idParam });
export type TemplateParams = z.infer<typeof templateParams>;
