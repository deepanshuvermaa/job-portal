import { z } from 'zod';

/** A site pathname such as /hi/driver-jobs-in-lucknow. */
export const seoPageQuery = z.object({ path: z.string().max(300).regex(/^\//, 'Must be a site path starting with /') });
export type SeoPageQuery = z.infer<typeof seoPageQuery>;
