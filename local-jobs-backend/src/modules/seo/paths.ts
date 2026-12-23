/**
 * The site paths of the crawlable pages and the links between them. A path is site-relative and carries its language:
 * `/hi/...` is Hindi, no prefix is English. Grammar (after the prefix):
 *   /jobs-in-<city>   /<category>-jobs-in-<city>   /<category>-jobs   /job/<slug>-<uuid>
 * A path that does not fit is not an SEO page at all (the app handles it); one that fits but names a category or city we
 * do not know is a 404 page (decided by the service).
 */
import { slugify } from '../../domain/city-aliases';
import { config } from '../../platform/config';

export type Lang = 'en' | 'hi';

export type SeoTarget =
  | { kind: 'listing'; lang: Lang; category?: string; city?: string }
  | { kind: 'job'; lang: Lang; jobId: string };

const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const WORDS = '[a-z]+(?:-[a-z]+)*';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CITY_PAGE = new RegExp(`^/jobs-in-(${SLUG})$`);
const CATEGORY_IN_CITY = new RegExp(`^/(${WORDS})-jobs-in-(${SLUG})$`);
const CATEGORY_PAGE = new RegExp(`^/(${WORDS})-jobs$`);
// The slug is decorative and may be missing; the trailing UUID decides.
const JOB_PAGE = new RegExp(`^/job/(?:[a-z0-9-]*-)?(${UUID})$`);
/** Far longer than any real page path; keeps the patterns' work small whatever a client sends. */
const MAX_PATH = 200;

export function parseSeoPath(pathname: string): SeoTarget | null {
  if (pathname.length > MAX_PATH) return null;
  const lang: Lang = pathname.startsWith('/hi/') ? 'hi' : 'en';
  const path = lang === 'hi' ? pathname.slice(3) : pathname;
  let match: RegExpExecArray | null;
  if ((match = JOB_PAGE.exec(path))) return { kind: 'job', lang, jobId: match[1] };
  if ((match = CITY_PAGE.exec(path))) return { kind: 'listing', lang, city: match[1] };
  if ((match = CATEGORY_IN_CITY.exec(path))) return { kind: 'listing', lang, category: match[1], city: match[2] };
  if ((match = CATEGORY_PAGE.exec(path))) return { kind: 'listing', lang, category: match[1] };
  return null;
}

const prefix = (lang: Lang) => (lang === 'hi' ? '/hi' : '');

/** A city page, a category-in-city page or an all-India category page (at least one of the two is given). */
export function listingPath(lang: Lang, category?: string, city?: string): string {
  if (!city) return `${prefix(lang)}/${category}-jobs`;
  return `${prefix(lang)}/${category ? `${category}-jobs-in-${city}` : `jobs-in-${city}`}`;
}

const SLUG_MAX = 60;

/** `[/hi]/job/<slug>-<id>`: the slug is the title and city in ASCII, or the kind of work when the title has no Latin letters. */
export function jobPath(job: { id: string; title: string; city: string; job_type: string }, lang: Lang): string {
  const slug = slugify(`${slugify(job.title) || job.job_type} ${job.city}`).slice(0, SLUG_MAX).replace(/-+$/, '') || 'job';
  return `${prefix(lang)}/job/${slug}-${job.id}`;
}

/** The public site's origin: FRONTEND_URL, which config sets to https://<SITE_HOST> in production when it is not given. */
export const siteOrigin = () => new URL(config.FRONTEND_URL).origin;
