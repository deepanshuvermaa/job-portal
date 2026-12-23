import type { Language } from '../../types';
import { citySlug } from '../cities/cityArt';

/** Hindi pages of the public site live under `/hi`; English ones have no prefix (the server's URL grammar). */
export const langPrefix = (lang: Language) => (lang === 'hi' ? '/hi' : '');

/**
 * The public listing page for a city and/or kind of work: `/jobs-in-lucknow`, `/hi/driver-jobs-in-lucknow`,
 * `/driver-jobs`. With neither, the search page `/jobs`. `city` may be a display name or a slug.
 */
export function listingPath(lang: Language, { city, kind }: { city?: string; kind?: string } = {}): string {
  if (!city && !kind) return '/jobs';
  const where = city ? `jobs-in-${citySlug(city)}` : 'jobs';
  return `${langPrefix(lang)}/${kind ? `${kind}-${where}` : where}`;
}

const SLUG_MAX = 60;

/** `[/hi]/job/<slug>-<id>`, exactly as the server builds it (seo/paths.ts `jobPath`), so links match the canonical URL. */
export function jobPath(job: { id: string; title: string; city?: string | null; job_type?: string | null }, lang: Language): string {
  const slug = citySlug(`${citySlug(job.title) || job.job_type || ''} ${job.city ?? ''}`).slice(0, SLUG_MAX).replace(/-+$/, '') || 'job';
  return `${langPrefix(lang)}/job/${slug}-${job.id}`;
}

export type SeoRoute = { kind: 'listing' | 'job'; lang: Language };

const WORDS = '[a-z]+(?:-[a-z]+)*';
const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const LISTING = new RegExp(`^/(?:(?:${WORDS})-jobs(?:-in-${SLUG})?|jobs-in-${SLUG})$`);
const JOB = new RegExp(`^/job/(?:[a-z0-9-]*-)?${UUID}$`);

/** Whether a path is one of the server's SEO pages (same grammar as seo/paths.ts `parseSeoPath`), and its language. */
export function seoRoute(pathname: string): SeoRoute | null {
  if (pathname.length > 200) return null;
  const lang: Language = pathname.startsWith('/hi/') ? 'hi' : 'en';
  const rest = lang === 'hi' ? pathname.slice(3) : pathname;
  if (JOB.test(rest)) return { kind: 'job', lang };
  if (LISTING.test(rest)) return { kind: 'listing', lang };
  return null;
}

/** The site-relative part of one of the server's absolute page URLs (its canonical and alternates). */
export function sitePath(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}
