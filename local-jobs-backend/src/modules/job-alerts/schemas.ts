import { z } from 'zod';
import { ALERT_FREQUENCIES, EMPLOYMENT_TYPES } from '../../domain/constants';
import { optionalInt, textList } from '../../platform/http/validate';

export const alertPreferencesBody = z.object({
  categories: textList(20, 50).optional(),
  cities: textList(20, 100).optional(),
  min_salary: optionalInt(0, 10_000_000),
  employment_types: z.array(z.enum(EMPLOYMENT_TYPES)).max(EMPLOYMENT_TYPES.length).optional(),
  is_active: z.boolean().optional(),
  frequency: z.enum(ALERT_FREQUENCIES).optional(),
});
export type AlertPreferencesInput = z.infer<typeof alertPreferencesBody>;
