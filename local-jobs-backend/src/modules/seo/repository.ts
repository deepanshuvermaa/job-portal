import { sql, type RawBuilder } from 'kysely';
import { columnsOf, db } from '../../platform/db/db';
import { PUBLIC_JOB_COLUMNS, cityMatches, feedJobs, type FeedFilters } from '../jobs/repository';
import { EMPLOYER_BADGE } from '../public/repository';
import type { Facts } from './copy';

/** Every city, the most populous first, so the first of two cities sharing a name wins its slug. */
export function allCities() {
  return db.selectFrom('cities').select(['name', 'name_hi', 'state']).orderBy('population', 'desc').orderBy('name').execute();
}

/**
 * Open jobs counted per city (as typed, lower-cased) and kind of work, with the part-time and fresher ones among them:
 * every link count and the sitemap's page list come from this one query. Fresher is the feed's experience_level=0.
 */
export function openJobCounts() {
  const city = sql<string>`lower(btrim(j.city))`;
  return feedJobs({})
    .select([
      city.as('city'),
      'j.job_type',
      sql<number>`count(*)`.as('n'),
      sql<number>`count(*) filter (where j.employment_type = 'part-time')`.as('part_time'),
      sql<number>`count(*) filter (where j.experience_required <= 0)`.as('freshers'),
    ])
    .groupBy([city, 'j.job_type'])
    .execute();
}

export interface Facets extends Omit<Facts, 'total'> {
  /** Over the whole base set: open jobs per kind of work, and the part-time and fresher ones. */
  by_category: Record<string, number>;
  all_part_time: number;
  all_freshers: number;
}

/**
 * One aggregate over the open jobs of `base` (usually the page's city): counts per kind of work for the links, and the
 * FAQ's facts over the rows `inPage` keeps (the page's own category inside that city). Pay facts use monthly jobs only.
 */
export async function facets(base: FeedFilters, inPage: RawBuilder<boolean>): Promise<Facets> {
  const rows = feedJobs(base)
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select([
      'j.job_type',
      'j.employment_type',
      'j.experience_required',
      'ep.business_name',
      'ep.verification_status',
      sql<number | null>`case when j.salary_type = 'monthly' then coalesce(j.salary_min, j.salary_max) end`.as('pay_low'),
      sql<number | null>`case when j.salary_type = 'monthly' then coalesce(j.salary_max, j.salary_min) end`.as('pay_high'),
      inPage.as('in_page'),
    ]);
  const { rows: [facet] } = await sql<Facets>`
    with b as (${rows})
    select
      count(*) filter (where in_page and experience_required <= 0) as freshers,
      count(*) filter (where in_page and employment_type = 'part-time') as part_time,
      count(*) filter (where in_page and verification_status = 'approved') as verified,
      count(pay_low) filter (where in_page) as monthly,
      percentile_cont(0.25) within group (order by pay_low) filter (where in_page) as pay_p25,
      percentile_cont(0.75) within group (order by pay_high) filter (where in_page) as pay_p75,
      max(pay_high) filter (where in_page) as pay_max,
      count(*) filter (where employment_type = 'part-time') as all_part_time,
      count(*) filter (where experience_required <= 0) as all_freshers,
      (select coalesce(json_object_agg(job_type, n), '{}') from (select job_type, count(*) as n from b group by job_type) c) as by_category,
      (select coalesce(json_agg(business_name), '[]') from (
        select business_name from b where in_page and business_name is not null
        group by business_name order by count(*) desc, business_name limit 3
      ) e) as employers
    from b`.execute(db);
  return facet;
}

/** Open jobs of the same kind of work, the given city's first, newest first; the public list's item columns. */
export function similarJobs(jobId: string, jobType: string, city: string | undefined, limit: number) {
  let query = feedJobs({ category: jobType })
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select([...columnsOf('j', PUBLIC_JOB_COLUMNS), ...EMPLOYER_BADGE])
    .where('j.id', '<>', jobId);
  if (city) query = query.orderBy(cityMatches(city), 'desc');
  return query.orderBy('j.created_at', 'desc').limit(limit).execute();
}

/** A job's kind of work and city whatever its status, so a closed job's page can still point to open ones. */
export function jobKind(jobId: string) {
  return db.selectFrom('jobs').select(['job_type', 'city']).where('id', '=', jobId).executeTakeFirst();
}

/** One sitemap file of open jobs, oldest first so new jobs land in the last file and earlier files stay stable. */
export function openJobsForSitemap(offset: number, limit: number) {
  return feedJobs({})
    .select(['j.id', 'j.title', 'j.city', 'j.job_type', 'j.updated_at'])
    .orderBy('j.created_at')
    .orderBy('j.id')
    .offset(offset)
    .limit(limit)
    .execute();
}
