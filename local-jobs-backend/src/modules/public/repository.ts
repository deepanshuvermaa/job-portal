import { sql } from 'kysely';
import { columnsOf, db } from '../../platform/db/db';
import { offsetOf } from '../../platform/http/pagination';
import { PUBLIC_JOB_COLUMNS, cityMatches, distanceKm, employerInGoodStanding, feedJobs, notExpired, type FeedFilters } from '../jobs/repository';
import type { PublicJobsQuery } from './schemas';
import { WORKER_CARD_COLUMNS } from './worker-columns';


/** Public employer card: no phone, contact person, PAN, GST or documents (CONTRACTS §4). */
const PUBLIC_EMPLOYER_COLUMNS = [
  'user_id',
  'business_name',
  'business_type',
  'city',
  'state',
  'description',
  'industry',
  'employee_count',
  'company_logo_url',
  'verification_status',
  'average_rating',
  'total_ratings',
  'total_hires',
  'created_at',
] as const;

/** What an employer may see of a worker they have a relationship with. Never Aadhaar or documents. */
const PUBLIC_WORKER_COLUMNS = [
  ...WORKER_CARD_COLUMNS,
  'wp.preferred_job_types',
  'wp.gender',
  'wp.average_rating',
  'wp.total_ratings',
  'wp.total_hires',
  'wp.created_at',
] as const;

export async function stats() {
  const count = (table: 'jobs' | 'worker_profiles' | 'employer_profiles' | 'applications') =>
    db.selectFrom(table).select(eb => eb.fn.countAll<number>().as('n'));
  const [jobs, workers, employers, applications] = await Promise.all([
    count('jobs').where('status', '=', 'open').where(notExpired('jobs')).where('deleted_at', 'is', null).executeTakeFirstOrThrow(),
    count('worker_profiles').where('deleted_at', 'is', null).executeTakeFirstOrThrow(),
    count('employer_profiles').where('deleted_at', 'is', null).executeTakeFirstOrThrow(),
    count('applications').executeTakeFirstOrThrow(),
  ]);
  return { jobs: jobs.n, workers: workers.n, employers: employers.n, applications: applications.n };
}


export const EMPLOYER_BADGE = ['ep.business_name', 'ep.company_logo_url', 'ep.verification_status as employer_verification_status'] as const;

export async function listOpenJobs({ page, limit, ...filters }: Pick<PublicJobsQuery, 'page' | 'limit'> & FeedFilters) {
  const base = feedJobs(filters);
  const withBadge = base
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select([...columnsOf('j', PUBLIC_JOB_COLUMNS), ...EMPLOYER_BADGE]);
  const ordered = filters.geo
    ? withBadge.select(distanceKm(filters.geo).as('distance_km')).orderBy('distance_km').orderBy('j.created_at', 'desc')
    : withBadge.orderBy('j.created_at', 'desc');
  const [rows, count] = await Promise.all([
    ordered
      .limit(limit)
      .offset(offsetOf({ page, limit }))
      .execute(),
    base.select(eb => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
  ]);
  return { rows, total: count.total };
}

export function findOpenJob(jobId: string) {
  return db
    .selectFrom('jobs as j')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select([
      ...columnsOf('j', PUBLIC_JOB_COLUMNS),
      ...EMPLOYER_BADGE,
      'ep.city as employer_city',
      'ep.state as employer_state',
      'ep.description as employer_description',
      'ep.industry as employer_industry',
      'ep.employee_count as employer_employee_count',
    ])
    .where('j.id', '=', jobId)
    .where('j.status', '=', 'open')
    .where(notExpired())
    .where('j.deleted_at', 'is', null)
    .where(employerInGoodStanding())
    .executeTakeFirst();
}

export function activeTestimonials() {
  return db
    .selectFrom('testimonials')
    .select(['id', 'quote', 'quote_hindi', 'author_name', 'author_role', 'author_company', 'photo_url', 'display_order'])
    .where('is_active', '=', true)
    // Same order as the admin list, so the console's preview matches the site on ties.
    .orderBy('display_order', 'asc')
    .orderBy('created_at', 'asc')
    .execute();
}

export function employerLogos(limit: number) {
  return db
    .selectFrom('employer_profiles')
    .select(['business_name', 'company_logo_url as logo_url'])
    .where('verification_status', '=', 'approved')
    .where('deleted_at', 'is', null)
    .where('company_logo_url', 'is not', null)
    .limit(limit)
    .execute();
}

export function salaryInsights(filters: { job_type?: string; city?: string }) {
  let query = db
    .selectFrom('jobs')
    .where('status', '=', 'open')
    .where(notExpired('jobs'))
    .where('deleted_at', 'is', null)
    .where('salary_min', 'is not', null)
    .where('salary_max', 'is not', null);
  if (filters.job_type) query = query.where('job_type', '=', filters.job_type);
  if (filters.city) query = query.where(cityMatches(filters.city, 'jobs'));
  return query
    .select([
      sql<number | null>`round(avg((salary_min + salary_max) / 2))`.as('avg_salary'),
      sql<number | null>`min(salary_min)`.as('min_salary'),
      sql<number | null>`max(salary_max)`.as('max_salary'),
      eb => eb.fn.countAll<number>().as('sample_size'),
    ])
    .executeTakeFirstOrThrow();
}

export function findApprovedEmployer(employerId: string) {
  return db
    .selectFrom('employer_profiles as ep')
    .innerJoin('users as u', 'u.id', 'ep.user_id')
    .select([...columnsOf('ep', PUBLIC_EMPLOYER_COLUMNS), 'u.is_verified'])
    .where('ep.user_id', '=', employerId)
    .where('ep.verification_status', '=', 'approved')
    .where('ep.deleted_at', 'is', null)
    .where('u.deleted_at', 'is', null)
    .executeTakeFirst();
}

export function openJobsOfEmployer(employerId: string, limit: number) {
  return db
    .selectFrom('jobs')
    .select(PUBLIC_JOB_COLUMNS)
    .where('employer_id', '=', employerId)
    .where('status', '=', 'open')
    .where(notExpired('jobs'))
    .where('deleted_at', 'is', null)
    .where(sql<boolean>`public.employer_in_good_standing(employer_id)`)
    .orderBy('created_at', 'desc')
    .limit(limit)
    .execute();
}

export function findWorkerForEmployer(workerId: string) {
  return db
    .selectFrom('worker_profiles as wp')
    .innerJoin('users as u', 'u.id', 'wp.user_id')
    .select([...PUBLIC_WORKER_COLUMNS, 'wp.contact_phone', 'u.phone', 'u.is_verified'])
    .where('wp.user_id', '=', workerId)
    .where('wp.deleted_at', 'is', null)
    .where('u.deleted_at', 'is', null)
    .executeTakeFirst();
}

/**
 * Whether this employer may see the worker's profile and whether the contact is unlocked.
 * - Related: an application of theirs is shortlisted or hired, the employer paid to unlock the
 *   contact, or (legacy) a connection was approved.
 * - Unlocked: a paid unlock, an interview scheduled or done, or (legacy) an approved connection.
 */
export async function employerAccessToWorker(employerId: string, workerId: string) {
  const { rows } = await sql<{ related: boolean; unlocked: boolean }>`
    with pair as (
      select
        exists (
          select 1 from contact_unlocks cu where cu.worker_id = ${workerId} and cu.employer_id = ${employerId} and cu.revoked_at is null
        ) as paid,
        exists (
          select 1 from connections c
          where c.worker_id = ${workerId} and c.employer_id = ${employerId} and c.status = 'approved'
        ) as connected,
        -- An admin revoke wins over every other way the phone could be shared (interview, legacy connection).
        exists (
          select 1 from contact_unlocks cu where cu.worker_id = ${workerId} and cu.employer_id = ${employerId} and cu.revoked_at is not null
        ) as revoked
    )
    select
      pair.paid or pair.connected or exists (
        select 1 from applications a join jobs j on j.id = a.job_id
        where a.worker_id = ${workerId} and j.employer_id = ${employerId}
          and a.status in ('shortlisted', 'hired')
      ) as related,
      not pair.revoked and (pair.paid or pair.connected or exists (
        select 1 from scheduled_interviews i
        where i.worker_id = ${workerId} and i.employer_id = ${employerId}
          and i.status in ('scheduled', 'completed')
      )) as unlocked
    from pair`.execute(db);
  return rows[0];
}
