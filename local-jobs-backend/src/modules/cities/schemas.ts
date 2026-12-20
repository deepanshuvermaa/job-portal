import { z } from 'zod';

/**
 * Not `searchTerm`: that strips combining marks, which would mangle Devanagari ("पुणे" loses its matras).
 * Only the ILIKE wildcards and the escape character are removed here.
 */
export const citiesQuery = z.object({
  q: z
    .string()
    .transform(s => s.replace(/[%_\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50))
    .optional(),
});
export type CitiesQuery = z.infer<typeof citiesQuery>;
