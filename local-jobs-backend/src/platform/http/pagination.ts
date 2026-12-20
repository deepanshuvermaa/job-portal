import { z } from 'zod';
import { LIMITS } from '../../domain/constants';

/**
 * `?page&limit`, with limit clamped to 1..50 rather than rejected. A page past LIMITS.PAGE_MAX is
 * refused (400), not clamped, so a scraper cannot make the database walk a deep OFFSET (#12).
 * `defaultLimit` is the page size when the client sends none; `maxPage` is the deepest page served.
 */
export const pageQuery = (defaultLimit: number = LIMITS.PAGE_SIZE_DEFAULT, maxPage: number = LIMITS.PAGE_MAX) =>
  z.object({
    page: z.coerce
      .number()
      .int()
      .min(1)
      .catch(1)
      .default(1)
      .pipe(z.number().max(maxPage, `Pages go up to ${maxPage}; narrow the search instead`)),
    limit: z.coerce
      .number()
      .int()
      .catch(defaultLimit)
      .default(defaultLimit)
      .transform(n => Math.min(LIMITS.PAGE_SIZE_MAX, Math.max(1, n))),
  });

export const paginationQuery = pageQuery();
/** For lists a page shows whole most of the time (reviews, saved jobs, the employer's jobs, reports). */
export const longPageQuery = pageQuery(LIMITS.PAGE_SIZE_MAX);
/** Every `/api/admin/*` list: the same paging with a far deeper ceiling (LIMITS.ADMIN_PAGE_MAX). */
export const adminPaginationQuery = pageQuery(LIMITS.PAGE_SIZE_DEFAULT, LIMITS.ADMIN_PAGE_MAX);
export type Pagination = z.infer<typeof paginationQuery>;

export const offsetOf = ({ page, limit }: Pagination) => (page - 1) * limit;

/** Runs a page query and its count together: `{ rows, total }`, ready for `paginated()`. */
export async function withTotal<R>(rows: Promise<R[]>, count: Promise<{ total: string | number | bigint }>) {
  const [list, { total }] = await Promise.all([rows, count]);
  return { rows: list, total: Number(total) };
}

/**
 * Free-text search input reduced to letters, digits, spaces and hyphens, so it can be used
 * inside an ILIKE pattern without wildcards or injection.
 */
export const searchTerm = z
  .string()
  // Keep letters, combining marks (Devanagari vowel signs and virama are \p{M}), digits, spaces and
  // hyphens; everything else, including the LIKE wildcards % and _, becomes a space.
  .transform(s => s.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim())
  .transform(s => s.slice(0, LIMITS.SEARCH_TERM_MAX))
  .optional();
