/**
 * Crawlable city / category listing pages and public job pages. One build per path serves both the API the React pages
 * render from and the HTML the server sends crawlers (mountSite). Counts come from the same feed filter as
 * GET /api/public/jobs, so a page's number always equals the list's total.
 */
import { sql } from 'kysely';
import { cityAliasGroup, slugify } from '../../domain/city-aliases';
import { AppError } from '../../platform/http/app-error';
import { searchTerm } from '../../platform/http/pagination';
import { publicJobsQuery } from '../public/schemas';
import { badge, openJob, openJobs } from '../public/service';
import * as copy from './copy';
import { robotsTxt, sitemapIndex, urlSet, type SitemapUrl } from './html';
import { jobPath, listingPath, parseSeoPath, siteOrigin, type Lang, type SeoTarget } from './paths';
import * as repo from './repository';

export interface SeoLink {
  label: string;
  /** Site-relative, language prefix included. */
  path: string;
  count?: number;
}
export interface SeoCluster {
  key: string;
  title: string;
  links: SeoLink[];
}
export interface SeoCity {
  slug: string;
  name: string;
  name_hi: string | null;
  state: string | null;
}
type PublicJob = Awaited<ReturnType<typeof openJob>>;
type JobListItem = Awaited<ReturnType<typeof openJobs>>['rows'][number];

export interface SeoPage {
  kind: 'listing' | 'job';
  lang: Lang;
  status: 200 | 404;
  robots: 'index,follow' | 'noindex,follow';
  title: string;
  description: string;
  h1: string;
  canonical: string;
  alternates: { en: string; hi: string };
  breadcrumbs: SeoLink[];
  faq: { q: string; a: string }[];
  clusters: SeoCluster[];
  jsonLd: object[];
  /** Listing pages: exactly the GET /api/public/jobs filter for this page's list, and its total. */
  filter?: { city?: string; category?: string; employment_type?: string; experience_level?: number };
  total?: number;
  city?: SeoCity;
  category?: string;
  /** Job pages: the GET /api/public/jobs/:jobId object, and up to 6 similar list items. */
  job?: PublicJob;
  similar?: JobListItem[];
}

/** One job in the server's pre-render: its link, title and "business · place · pay" line. */
export interface SeoCard {
  path: string;
  title: string;
  line: string;
}
export interface SeoBuild {
  page: SeoPage;
  /** Paragraphs under the H1 (a job page's summary and description). */
  intro: string[];
  cards: SeoCard[];
}

const MINUTE = 60_000;
const ITEM_LIST_SIZE = 20;
const SIMILAR_JOBS = 6;
const MAX_LINKS = 12;
const JOBS_PER_SITEMAP = 5_000;
/** The app's public pages besides the generated ones. */
const STATIC_PAGES = ['/', '/jobs', '/pricing', '/terms', '/privacy', '/refund-policy', '/grievance', '/contact'];

/** Each key's promise for `ttlMs`, at most `max` keys (the oldest goes first); a failed load is not kept. */
function memo<T>(ttlMs: number, max: number) {
  const entries = new Map<string, { expires: number; value: Promise<T> }>();
  const get = (key: string, load: () => Promise<T>): Promise<T> => {
    const hit = entries.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
    entries.delete(key);
    if (entries.size >= max) entries.delete(entries.keys().next().value as string);
    const entry = { expires: Date.now() + ttlMs, value: load() };
    entries.set(key, entry);
    entry.value.catch(() => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    return entry.value;
  };
  return Object.assign(get, { clear: () => entries.clear() });
}

// Concurrent requests for one path share a build; a crawler's sweep cannot grow the cache past its bound.
const pageCache = memo<SeoBuild>(5 * MINUTE, 500);
const totalsCache = memo<Totals>(5 * MINUTE, 1);
const sitemapCache = memo<string | null>(15 * MINUTE, 100);

// ---- cities ----

type CityRow = Awaited<ReturnType<typeof repo.allCities>>[number];
let cityIndex: Promise<Map<string, CityRow>> | undefined;

/** Every city by slug. Read once: the table only changes with a migration, which comes with a restart. */
function cities(): Promise<Map<string, CityRow>> {
  if (!cityIndex) {
    cityIndex = repo.allCities().then(rows => {
      const bySlug = new Map<string, CityRow>();
      for (const row of rows) {
        const slug = slugify(row.name);
        if (slug && !bySlug.has(slug)) bySlug.set(slug, row);
      }
      return bySlug;
    });
    cityIndex.catch(() => {
      cityIndex = undefined;
    });
  }
  return cityIndex;
}

/** An alias first (canonical slug and name, Hindi name from the first of its names we have), then the cities table. */
function resolveCity(index: Map<string, CityRow>, slug: string): SeoCity | undefined {
  const group = cityAliasGroup(slug);
  if (group) {
    const row = group.map(name => index.get(slugify(name))).find(Boolean);
    return { slug: slugify(group[0]), name: group[0], name_hi: row?.name_hi ?? null, state: row?.state ?? null };
  }
  const row = index.get(slug);
  return row && { slug, name: row.name, name_hi: row.name_hi, state: row.state };
}

// ---- open-job totals for links and sitemaps ----

interface Totals {
  /** Open jobs per city slug, per category then city slug (pseudo-categories too), and per category across India. */
  cities: Map<string, number>;
  pairs: Map<string, Map<string, number>>;
  categories: Map<string, number>;
  /** The city behind each slug, for labels. */
  places: Map<string, SeoCity>;
  jobs: number;
}

/**
 * Job cities are free text, so each distinct one is resolved like a page slug and only cities we know get links. The
 * counts are of jobs whose city resolves to the page's city; the page itself also counts jobs whose city merely
 * contains its name ("Pune City"), so a link can show slightly fewer jobs than the page it leads to, never more.
 */
function totals(): Promise<Totals> {
  return totalsCache('all', async () => {
    const [index, rows] = await Promise.all([cities(), repo.openJobCounts()]);
    const t: Totals = { cities: new Map(), pairs: new Map(), categories: new Map(), places: new Map(), jobs: 0 };
    const add = (map: Map<string, number>, key: string, n: number) => {
      if (n > 0) map.set(key, (map.get(key) ?? 0) + n);
    };
    for (const row of rows) {
      t.jobs += row.n;
      const counts: [string, number][] = [['part-time', row.part_time], ['fresher', row.freshers]];
      if (copy.isKindOfWork(row.job_type)) counts.push([row.job_type, row.n]);
      for (const [category, n] of counts) add(t.categories, category, n);
      const city = row.city ? resolveCity(index, slugify(row.city)) : undefined;
      if (!city) continue;
      t.places.set(city.slug, city);
      add(t.cities, city.slug, row.n);
      for (const [category, n] of counts) {
        if (!t.pairs.has(category)) t.pairs.set(category, new Map());
        add(t.pairs.get(category) as Map<string, number>, city.slug, n);
      }
    }
    return t;
  });
}

// ---- links ----

const home = (lang: Lang): SeoLink => ({ label: copy.home(lang), path: '/' });
const withCount = (link: SeoLink, count?: number): SeoLink => (count === undefined ? link : { ...link, count });
const cityLink = (lang: Lang, city: SeoCity, count?: number) =>
  withCount({ label: copy.heading(lang, { city }), path: listingPath(lang, undefined, city.slug) }, count);
const pairLink = (lang: Lang, category: string, city: SeoCity, count?: number) =>
  withCount({ label: copy.heading(lang, { category, city }), path: listingPath(lang, category, city.slug) }, count);
const categoryLink = (lang: Lang, category: string, count?: number) =>
  withCount({ label: copy.heading(lang, { category }), path: listingPath(lang, category) }, count);

/** Links with jobs only, most jobs first, at most 12; no cluster at all when none is left. */
function cluster(key: string, title: string, links: SeoLink[]): SeoCluster[] {
  const kept = links
    .filter(link => (link.count ?? 0) > 0)
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || a.path.localeCompare(b.path))
    .slice(0, MAX_LINKS);
  return kept.length > 0 ? [{ key, title, links: kept }] : [];
}

const topCities = (t: Totals, lang: Lang, except?: string) =>
  [...t.cities].filter(([slug]) => slug !== except).map(([slug, n]) => cityLink(lang, t.places.get(slug) as SeoCity, n));

const citiesFor = (t: Totals, lang: Lang, category: string, except?: string) =>
  [...(t.pairs.get(category) ?? [])]
    .filter(([slug]) => slug !== except)
    .map(([slug, n]) => pairLink(lang, category, t.places.get(slug) as SeoCity, n));

/** The most-searched kind of work in a city, across all cities, leaving out the page's own pair. */
const trending = (t: Totals, lang: Lang, category?: string, city?: string) =>
  copy.KINDS_OF_WORK.flatMap(kind => citiesFor(t, lang, kind, kind === category ? city : undefined));

const allIndia = (t: Totals, lang: Lang, except?: string) =>
  copy.CATEGORIES.filter(category => category !== except).map(category => categoryLink(lang, category, t.categories.get(category) ?? 0));

/** Category-in-city links counted exactly as those pages count, from the city's facets. */
const inCity = (lang: Lang, city: SeoCity, facets: repo.Facets, categories: string[]) =>
  categories.map(category =>
    pairLink(
      lang,
      category,
      city,
      category === 'part-time' ? facets.all_part_time : category === 'fresher' ? facets.all_freshers : facets.by_category[category] ?? 0,
    ),
  );

// ---- JSON-LD ----

const SCHEMA = 'https://schema.org';

const breadcrumbList = (crumbs: SeoLink[], origin: string) => ({
  '@context': SCHEMA,
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map((crumb, i) => ({ '@type': 'ListItem', position: i + 1, name: crumb.label, item: origin + crumb.path })),
});

const faqPage = (faq: SeoPage['faq']) => ({
  '@context': SCHEMA,
  '@type': 'FAQPage',
  mainEntity: faq.map(item => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
});

const EMPLOYMENT_TYPES: Record<string, string> = {
  'full-time': 'FULL_TIME',
  'part-time': 'PART_TIME',
  contract: 'CONTRACTOR',
  'daily-wage': 'TEMPORARY',
  temporary: 'TEMPORARY',
};
const SALARY_UNITS: Record<string, string> = { hourly: 'HOUR', daily: 'DAY', monthly: 'MONTH' };
const iso = (at: Date | string) => new Date(at).toISOString();

/** Google for Jobs. Only what the public job page already shows: never contact details. */
function jobPosting(job: PublicJob) {
  const unit = job.salary_type ? SALARY_UNITS[job.salary_type] : undefined;
  const low = job.salary_min ?? job.salary_max;
  const high = job.salary_max ?? job.salary_min;
  const years = job.experience_required ?? 0;
  return {
    '@context': SCHEMA,
    '@type': 'JobPosting',
    title: job.title,
    description: job.description,
    ...(job.created_at ? { datePosted: iso(job.created_at) } : {}),
    ...(job.expiry_date ? { validThrough: iso(job.expiry_date) } : {}),
    employmentType: EMPLOYMENT_TYPES[job.employment_type],
    ...(job.employer
      ? { hiringOrganization: { '@type': 'Organization', name: job.employer.business_name, ...(job.employer.logo_url ? { logo: job.employer.logo_url } : {}) } }
      : {}),
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        ...(job.location ? { streetAddress: job.location } : {}),
        addressLocality: job.city,
        ...(job.state ? { addressRegion: job.state } : {}),
        ...(job.pincode ? { postalCode: job.pincode } : {}),
        addressCountry: 'IN',
      },
    },
    ...(job.is_remote ? { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: { '@type': 'Country', name: 'India' } } : {}),
    ...(unit && low !== null
      ? { baseSalary: { '@type': 'MonetaryAmount', currency: 'INR', value: { '@type': 'QuantitativeValue', minValue: low, maxValue: high, unitText: unit } } }
      : {}),
    identifier: { '@type': 'PropertyValue', name: 'LocalJobs', value: job.id },
    ...(years > 0 ? { experienceRequirements: { '@type': 'OccupationalExperienceRequirements', monthsOfExperience: years * 12 } } : {}),
    ...(job.education_required ? { educationRequirements: job.education_required } : {}),
  };
}

// ---- pages ----

type CardJob = copy.JobFacts & { id: string; job_type: string; employer: { business_name: string } | null };
const cardOf = (lang: Lang, job: CardJob): SeoCard => ({
  path: jobPath(job, lang),
  title: job.title,
  line: copy.cardLine(lang, job, job.employer?.business_name),
});

const alternatesOf = (origin: string, pathOf: (lang: Lang) => string) => ({ en: origin + pathOf('en'), hi: origin + pathOf('hi') });

/** The GET /api/public/jobs query for a page, parsed by the list's own schema so both read it the same way. */
function listQuery(category: string | undefined, city: SeoCity | undefined) {
  return publicJobsQuery.parse({
    page: 1,
    limit: ITEM_LIST_SIZE,
    city: city?.name,
    // A pseudo-category is a filter of its own, not a job_type.
    category: category && copy.isKindOfWork(category) ? category : undefined,
    employment_type: category === 'part-time' ? 'part-time' : undefined,
    experience_level: category === 'fresher' ? 0 : undefined,
  });
}

/** The page's own narrowing inside its city's jobs, as feedJobs applies the same filter. */
function narrowing(category: string | undefined) {
  if (category === 'part-time') return sql<boolean>`j.employment_type = 'part-time'`;
  if (category === 'fresher') return sql<boolean>`j.experience_required <= 0`;
  if (category) return sql<boolean>`j.job_type = ${category}`;
  return sql<boolean>`true`;
}

async function buildListing(target: Extract<SeoTarget, { kind: 'listing' }>): Promise<SeoBuild> {
  const { lang, category } = target;
  const [index, t] = await Promise.all([cities(), totals()]);
  const city = target.city ? resolveCity(index, target.city) : undefined;
  if ((category && !copy.isCategory(category)) || (target.city && !city)) return missingListing(target, t);

  const scope = { category, city };
  const query = listQuery(category, city);
  // With a city, the facets cover all its jobs (for the links to its other pages) and narrow to this page for the FAQ.
  const base = city ? { city: query.city } : query;
  const [list, facets] = await Promise.all([openJobs(query), repo.facets(base, city ? narrowing(category) : sql<boolean>`true`)]);
  const total = list.page.total;

  const origin = siteOrigin();
  const pathOf = (l: Lang) => listingPath(l, category, city?.slug);
  const breadcrumbs = [home(lang)];
  if (city) breadcrumbs.push(cityLink(lang, city));
  if (category) breadcrumbs.push(city ? pairLink(lang, category, city) : categoryLink(lang, category));

  let clusters: SeoCluster[];
  if (city && !category) {
    clusters = [
      ...cluster('by-work', copy.clusterTitle('by-work', lang, scope), inCity(lang, city, facets, copy.KINDS_OF_WORK)),
      ...cluster('more', copy.clusterTitle('more', lang, scope), inCity(lang, city, facets, ['part-time', 'fresher'])),
      ...cluster('cities', copy.clusterTitle('cities', lang, scope), topCities(t, lang, city.slug)),
    ];
  } else if (city && category) {
    clusters = [
      ...cluster('same-city', copy.clusterTitle('same-city', lang, scope), inCity(lang, city, facets, copy.CATEGORIES.filter(c => c !== category))),
      ...cluster('same-work', copy.clusterTitle('same-work', lang, scope), citiesFor(t, lang, category, city.slug)),
      ...cluster('trending', copy.clusterTitle('trending', lang, scope), trending(t, lang, category, city.slug)),
    ];
  } else {
    const kind = category as string;
    clusters = [
      ...cluster('by-city', copy.clusterTitle('by-city', lang, scope), citiesFor(t, lang, kind)),
      ...cluster('other-work', copy.clusterTitle('other-work', lang, scope), allIndia(t, lang, kind)),
    ];
  }

  const h1 = copy.heading(lang, scope, total, !city);
  const faq = copy.faq(lang, scope, { ...facets, total });
  const cards = list.rows.map(row => cardOf(lang, row));
  const itemList = {
    '@context': SCHEMA,
    '@type': 'ItemList',
    numberOfItems: total,
    itemListElement: cards.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: origin + c.path, name: c.title })),
  };
  const filter: NonNullable<SeoPage['filter']> = {};
  if (query.city) filter.city = query.city;
  if (query.category) filter.category = query.category;
  if (query.employment_type) filter.employment_type = query.employment_type;
  if (query.experience_level !== undefined) filter.experience_level = query.experience_level;

  const page: SeoPage = {
    kind: 'listing',
    lang,
    status: 200,
    robots: total > 0 ? 'index,follow' : 'noindex,follow',
    title: copy.listingTitle(lang, scope, h1),
    description: copy.listingDescription(lang, scope, total),
    h1,
    canonical: origin + pathOf(lang),
    alternates: alternatesOf(origin, pathOf),
    breadcrumbs,
    faq,
    clusters,
    jsonLd: [breadcrumbList(breadcrumbs, origin), itemList, ...(faq.length > 0 ? [faqPage(faq)] : [])],
    filter,
    total,
    ...(city ? { city } : {}),
    ...(category ? { category } : {}),
  };
  return { page, intro: [], cards };
}

/** A path that fits the grammar but names a category or city we do not know: suggestions instead. */
function missingListing(target: Extract<SeoTarget, { kind: 'listing' }>, t: Totals): SeoBuild {
  const { lang } = target;
  const category = target.category && copy.isCategory(target.category) ? target.category : undefined;
  const origin = siteOrigin();
  const pathOf = (l: Lang) => listingPath(l, target.category, target.city);
  const clusters = [
    ...(category
      ? cluster('by-city', copy.clusterTitle('by-city', lang, { category }), citiesFor(t, lang, category))
      : cluster('cities', copy.clusterTitle('any-city', lang, {}), topCities(t, lang))),
    ...cluster('other-work', copy.clusterTitle('any-work', lang, {}), allIndia(t, lang)),
  ];
  const page: SeoPage = {
    kind: 'listing',
    lang,
    status: 404,
    robots: 'noindex,follow',
    ...copy.notFound('listing', lang),
    canonical: origin + pathOf(lang),
    alternates: alternatesOf(origin, pathOf),
    breadcrumbs: [home(lang)],
    faq: [],
    clusters,
    jsonLd: [],
    ...(category ? { category } : {}),
  };
  return { page, intro: [], cards: [] };
}

async function buildJob({ lang, jobId }: Extract<SeoTarget, { kind: 'job' }>): Promise<SeoBuild> {
  const [index, t, job] = await Promise.all([
    cities(),
    totals(),
    openJob(jobId).catch((err: unknown) => {
      if (err instanceof AppError && err.status === 404) return undefined;
      throw err;
    }),
  ]);
  // A closed or expired job still has a kind of work and a city to suggest open jobs from.
  const row = job ?? (await repo.jobKind(jobId));
  const city = row ? resolveCity(index, slugify(row.city)) : undefined;
  const category = row && copy.isKindOfWork(row.job_type) ? row.job_type : undefined;
  const near = city ? city.name : row && searchTerm.parse(row.city);
  const [similarRows, facets] = await Promise.all([
    row ? repo.similarJobs(jobId, row.job_type, near || undefined, SIMILAR_JOBS) : Promise.resolve([]),
    city ? repo.facets({ city: listQuery(undefined, city).city }, sql<boolean>`true`) : Promise.resolve(undefined),
  ]);
  const similar = similarRows.map(badge);

  const origin = siteOrigin();
  const scope = { category, city };
  const breadcrumbs = [home(lang)];
  if (city) breadcrumbs.push(cityLink(lang, city));
  if (category) breadcrumbs.push(city ? pairLink(lang, category, city) : categoryLink(lang, category));
  const clusters = [
    ...(city && facets ? cluster('same-city', copy.clusterTitle('job-same-city', lang, scope), inCity(lang, city, facets, copy.CATEGORIES)) : []),
    ...(category ? cluster('same-work', copy.clusterTitle('same-work', lang, scope), citiesFor(t, lang, category, city?.slug)) : []),
    ...cluster('trending', copy.clusterTitle('trending', lang, scope), trending(t, lang, category, city?.slug)),
  ];
  const cards = similar.map(item => cardOf(lang, item));

  if (!job) {
    const pathOf = (l: Lang) => `${l === 'hi' ? '/hi' : ''}/job/${jobId}`;
    const page: SeoPage = {
      kind: 'job',
      lang,
      status: 404,
      robots: 'noindex,follow',
      ...copy.notFound('job', lang),
      canonical: origin + pathOf(lang),
      alternates: alternatesOf(origin, pathOf),
      breadcrumbs,
      faq: [],
      clusters: clusters.length > 0 ? clusters : cluster('other-work', copy.clusterTitle('any-work', lang, {}), allIndia(t, lang)),
      jsonLd: [],
      similar,
    };
    return { page, intro: [], cards };
  }

  const where = city ? copy.cityName(lang, city) : job.city;
  const business = job.employer?.business_name ?? null;
  const self = { label: job.title, path: jobPath(job, lang) };
  const page: SeoPage = {
    kind: 'job',
    lang,
    status: 200,
    robots: 'index,follow',
    title: copy.jobTitle(lang, job, where, business),
    description: copy.jobDescription(lang, job, where),
    h1: job.title,
    canonical: origin + self.path,
    alternates: alternatesOf(origin, l => jobPath(job, l)),
    breadcrumbs: [...breadcrumbs, self],
    faq: [],
    clusters,
    jsonLd: [breadcrumbList([...breadcrumbs, self], origin), jobPosting(job)],
    job,
    similar,
  };
  return { page, intro: [copy.cardLine(lang, job, business), job.description], cards };
}

/** The page for a parsed path, built at most once per 5 minutes. */
export function build(target: SeoTarget): Promise<SeoBuild> {
  return pageCache(JSON.stringify(target), () => (target.kind === 'job' ? buildJob(target) : buildListing(target)));
}

/** GET /api/public/seo/page: a 404 page is still data (status 404 inside); a path outside the grammar is not a page. */
export async function pageAt(path: string): Promise<SeoPage> {
  const target = parseSeoPath(path);
  if (!target) throw AppError.notFound('This is not a jobs page');
  return (await build(target)).page;
}

// ---- robots.txt and sitemaps ----

export const robots = () => robotsTxt(siteOrigin());

/** Both language versions of a page, each listing the other (and x-default, English). */
function localized(origin: string, pathOf: (lang: Lang) => string, lastmod?: Date | string | null): SitemapUrl[] {
  const alternates = alternatesOf(origin, pathOf);
  const modified = lastmod ? iso(lastmod) : undefined;
  return [
    { loc: alternates.en, lastmod: modified, alternates },
    { loc: alternates.hi, lastmod: modified, alternates },
  ];
}

/** The sitemap index, pages.xml or jobs-<n>.xml for `path`; null for a jobs file past the last one. */
export function sitemap(path: string): Promise<string | null> {
  return sitemapCache(path, async () => {
    const origin = siteOrigin();
    const t = await totals();
    const files = Math.ceil(t.jobs / JOBS_PER_SITEMAP);
    if (path === '/sitemap.xml') {
      const jobFiles = Array.from({ length: files }, (_, i) => `${origin}/sitemaps/jobs-${i + 1}.xml`);
      return sitemapIndex([`${origin}/sitemaps/pages.xml`, ...jobFiles]);
    }
    if (path === '/sitemaps/pages.xml') {
      // Only pages with open jobs: every count in the totals is at least 1.
      const listings = [
        ...[...t.cities.keys()].map(slug => (l: Lang) => listingPath(l, undefined, slug)),
        ...[...t.pairs].flatMap(([category, bySlug]) => [...bySlug.keys()].map(slug => (l: Lang) => listingPath(l, category, slug))),
        ...[...t.categories.keys()].map(category => (l: Lang) => listingPath(l, category)),
      ];
      return urlSet([...STATIC_PAGES.map(p => ({ loc: origin + p })), ...listings.flatMap(pathOf => localized(origin, pathOf))]);
    }
    const n = Number(/^\/sitemaps\/jobs-(\d+)\.xml$/.exec(path)?.[1]);
    if (!(n >= 1 && n <= files)) return null;
    const rows = await repo.openJobsForSitemap((n - 1) * JOBS_PER_SITEMAP, JOBS_PER_SITEMAP);
    // Only ids the page grammar reads: the database generates UUIDs, but a hand-made id would list a page we never render.
    const pages = rows.filter(job => parseSeoPath(jobPath(job, 'en')));
    return urlSet(pages.flatMap(job => localized(origin, l => jobPath(job, l), job.updated_at)));
  });
}

/** For tests: forget every cached page, total and sitemap. */
export function clearSeoCaches(): void {
  pageCache.clear();
  totalsCache.clear();
  sitemapCache.clear();
}
