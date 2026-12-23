import { sql, type Insertable, type Updateable } from 'kysely';
import { columnsOf, db, isRaised, type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { workTypesIn } from '../../domain/work-words';
import { cityNames } from '../../domain/city-aliases';
import type { Jobs } from '../../platform/db/database.types';
import { offsetOf, type Pagination } from '../../platform/http/pagination';
import { MODERATED_FIELDS } from './moderation';
import type { FeedFilterInput } from './schemas';

/** What anyone may see of a job. Never includes contact_phone, contact_email or contact_person. */
export const PUBLIC_JOB_COLUMNS = [
  'id',
  'employer_id',
  'title',
  'description',
  'job_type',
  'employment_type',
  'location',
  'city',
  'state',
  'pincode',
  'salary_min',
  'salary_max',
  'salary_type',
  'required_skills',
  'experience_required',
  'education_required',
  'qualification',
  'vacancies',
  'vacancies_filled',
  'benefits',
  'perks',
  'working_hours',
  'working_days',
  'incentives',
  'department',
  'role',
  'min_age',
  'max_age',
  'gender_preference',
  'interview_location',
  'is_remote',
  'is_featured',
  'status',
  'views_count',
  'applications_count',
  'expiry_date',
  'created_at',
  'updated_at',
] as const;

/** The owning employer also sees the contact details they entered and moderation timestamps. */
const OWNER_JOB_COLUMNS = [
  ...PUBLIC_JOB_COLUMNS,
  'contact_phone',
  'contact_email',
  'contact_person',
  'approved_at',
  'last_extended_at',
  'moderation_reasons',
  'rejection_reason',
  'rejection_note',
  'rejected_at',
] as const;

const EMPLOYER_SUMMARY = ['ep.business_name as employer_business_name', 'ep.average_rating as employer_average_rating'] as const;

/** A point and a radius; see jobs_near() (migration 20261220030200). */
export interface GeoFilter {
  lat: number;
  lng: number;
  radiusKm: number;
}

/** Ids of open jobs inside the radius. The function applies the indexed bounding box before the haversine. */
export const nearbyJobIds = (geo: GeoFilter) =>
  sql<string>`(select job_id from jobs_near(${geo.lat}::float8, ${geo.lng}::float8, ${geo.radiusKm}::float8))`;

/** Distance in km from the point to the job's city (alias `j` must be the jobs table). Null when the job has no coordinates. */
export const distanceKm = (geo: GeoFilter) =>
  sql<number | null>`round(geo_distance_km(${geo.lat}::float8, ${geo.lng}::float8, j.latitude::float8, j.longitude::float8)::numeric, 1)`;

export function findContent(jobId: string) {
  return db.selectFrom('jobs').select(MODERATED_FIELDS).where('id', '=', jobId).executeTakeFirst();
}

/** The fields an edit must stay consistent with once the patch is applied. */
export function findRanges(jobId: string) {
  return db.selectFrom('jobs').select(['salary_min', 'salary_max', 'min_age', 'max_age']).where('id', '=', jobId).executeTakeFirst();
}

/** What the employer needs after an edit: whether the job is live or waiting, and why it waits. */
export function findModerationState(jobId: string) {
  return db.selectFrom('jobs').select(['status', 'moderation_reasons']).where('id', '=', jobId).executeTakeFirst();
}

export function findForOwnership(jobId: string, conn: Executor = db) {
  return conn
    .selectFrom('jobs')
    .select(['id', 'employer_id', 'status', 'title', 'city'])
    .where('id', '=', jobId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
}

/**
 * Raises PLAN_LIMIT (403) when the employer has no free active-job slot; see assert_job_slot(). The
 * response carries the limit as `details.limit` so the app can name it.
 */
async function assertJobSlot(employerId: string, conn: Executor): Promise<void> {
  try {
    await sql`select assert_job_slot(${employerId})`.execute(conn);
  } catch (err) {
    if (!isRaised(err, 'PLAN_LIMIT')) throw err;
    // The failed statement aborted the transaction, so the limit is read on a fresh connection.
    const { rows } = await sql<{ limit: number; free: boolean }>`select job_slot_limit(${employerId}) as limit, not employer_payments_enabled() as free`.execute(db);
    const limit = rows[0]?.limit ?? null;
    const free = rows[0]?.free ?? false;
    // While everything is free there is nothing to upgrade to, so the message only says what to do.
    const message =
      free && limit !== null
        ? `You can have up to ${limit} active jobs at a time. Close one to post another.`
        : 'Your plan allows no more active jobs. Upgrade to post more.';
    throw new AppError('PLAN_LIMIT', 403, message, undefined, { limit, free });
  }
}

/** Runs inside the write's transaction, so what it does commits or fails together with the job. */
export type AfterWrite = (trx: Executor, job: { id: string }) => Promise<unknown>;

/** Every new job, whether from the form or a template, takes a slot in the same transaction as its insert. */
export function insert(values: Insertable<Jobs>, afterWrite?: AfterWrite) {
  return db.transaction().execute(async trx => {
    if (values.employer_id) await assertJobSlot(values.employer_id, trx);
    const job = await trx.insertInto('jobs').values(values).returning(OWNER_JOB_COLUMNS).executeTakeFirstOrThrow();
    await afterWrite?.(trx, job);
    return job;
  });
}

/** Reopening takes a slot again, like a new job. */
export function reopen(jobId: string, employerId: string, afterWrite?: AfterWrite) {
  return db.transaction().execute(async trx => {
    await assertJobSlot(employerId, trx);
    await trx.updateTable('jobs').set({ status: 'open' }).where('id', '=', jobId).execute();
    // Workers only lost these applications because the employer closed the job; reopening gives them back.
    await trx
      .updateTable('applications')
      .set({ status: 'pending', closed_reason: null, status_updated_at: sql`now()`, updated_at: sql`now()` })
      .where('job_id', '=', jobId)
      .where('status', '=', 'rejected')
      .where('closed_reason', '=', 'job_closed')
      .execute();
    await afterWrite?.(trx, { id: jobId });
  });
}

export async function update(jobId: string, values: Updateable<Jobs>, conn: Executor = db): Promise<void> {
  if (Object.values(values).every(v => v === undefined)) return;
  await conn.updateTable('jobs').set(values).where('id', '=', jobId).execute();
}

/** One of the employer's jobs as `listByEmployer` returns it. */
export function findOwned(jobId: string, employerId: string) {
  return db.selectFrom('jobs').select(OWNER_JOB_COLUMNS).where('id', '=', jobId).where('employer_id', '=', employerId).where('deleted_at', 'is', null).executeTakeFirst();
}

/** One page of the employer's jobs, newest first, with the total and a count per status across all of them. */
export async function listByEmployer(employerId: string, page: Pagination) {
  const base = db.selectFrom('jobs').where('employer_id', '=', employerId).where('deleted_at', 'is', null);
  const [rows, byStatus] = await Promise.all([
    base.select(OWNER_JOB_COLUMNS).orderBy('created_at', 'desc').orderBy('id', 'desc').limit(page.limit).offset(offsetOf(page)).execute(),
    base.select(eb => ['status', eb.fn.countAll<string>().as('n')]).groupBy('status').execute(),
  ]);
  const counts: Record<string, number> = {};
  let total = 0;
  for (const { status, n } of byStatus) {
    total += Number(n);
    if (status) counts[status] = Number(n);
  }
  return { rows, total, counts };
}

export async function employerStanding(employerId: string | null): Promise<boolean> {
  const { rows } = await sql<{ ok: boolean }>`select public.employer_in_good_standing(${employerId}) as ok`.execute(db);
  return rows[0]?.ok ?? true;
}

export async function postingSuspended(employerId: string): Promise<boolean> {
  const row = await db.selectFrom('employer_profiles').select('posting_suspended_at').where('user_id', '=', employerId).executeTakeFirst();
  return row?.posting_suspended_at != null;
}

export function findPublic(jobId: string) {
  return db
    .selectFrom('jobs as j')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select([...columnsOf('j', PUBLIC_JOB_COLUMNS), ...EMPLOYER_SUMMARY])
    .where('j.id', '=', jobId)
    .where('j.deleted_at', 'is', null)
    .executeTakeFirst();
}

/**
 * True unless the job's employer is banned, removed or rejected. Applied at read time, not by closing
 * their jobs, so lifting the ban or the rejection brings the jobs straight back (CONTRACTS A22).
 */
export const employerInGoodStanding = (alias = 'j') => sql<boolean>`public.employer_in_good_standing(${sql.ref(`${alias}.employer_id`)})`;

/**
 * False once the job is past its expiry date (#5). The daily expire-jobs task closes such jobs; until it has run, every
 * read that lists open jobs to workers adds this, so a late task never shows an expired job. No expiry means none.
 */
export const notExpired = (alias = 'j') => sql<boolean>`(${sql.ref(`${alias}.expiry_date`)} is null or ${sql.ref(`${alias}.expiry_date`)} > now())`;

/**
 * The job's city contains one of the names this city goes by, so "Bengaluru" also matches jobs posted in "Bangalore"
 * (domain/city-aliases.ts). One ILIKE per name, OR-ed, so the trigram index on city still serves each of them.
 */
export const cityMatches = (city: string, alias = 'j') =>
  sql<boolean>`(${sql.join(
    cityNames(city).map(name => sql`${sql.ref(`${alias}.city`)} ilike ${`%${name}%`}`),
    sql` or `,
  )})`;

/** The feed filters once the place is resolved: `geo` stands for lat/lng/radius_km. */
export type FeedFilters = Omit<FeedFilterInput, 'lat' | 'lng' | 'radius_km'> & { geo?: GeoFilter };

/** Open jobs of employers in good standing, narrowed by the feed's filters. A resolved radius replaces the city match. */
export function feedJobs(filters: FeedFilters) {
  let query = db.selectFrom('jobs as j').where('j.status', '=', 'open').where('j.deleted_at', 'is', null).where(notExpired()).where(employerInGoodStanding());
  if (filters.keyword) {
    // `searchTerm` has already stripped % and _, so the term is matched literally.
    const pattern = `%${filters.keyword}%`;
    // A search that names a kind of work in everyday words ("ड्राइवर की नौकरी", "chowkidar") also finds jobs of that type.
    const types = workTypesIn(filters.keyword);
    query = query.where(eb =>
      eb.or([
        eb('j.title', 'ilike', pattern),
        eb('j.description', 'ilike', pattern),
        // skills_text() is the IMMUTABLE wrapper the trigram index is built on (migration 20261219000700).
        eb(sql<string>`skills_text(j.required_skills)`, 'ilike', pattern),
        ...(types.length > 0 ? [eb('j.job_type', 'in', types)] : []),
      ]),
    );
  }
  // A resolved radius replaces the city-name match.
  if (filters.geo) query = query.where('j.id', 'in', nearbyJobIds(filters.geo));
  else if (filters.city) query = query.where(cityMatches(filters.city));
  if (filters.category) query = query.where('j.job_type', '=', filters.category);
  if (filters.employment_type) query = query.where('j.employment_type', '=', filters.employment_type);
  if (filters.is_remote === 'true') query = query.where('j.is_remote', '=', true);
  if (filters.min_salary !== undefined) query = query.where('j.salary_min', '>=', filters.min_salary);
  if (filters.max_salary !== undefined) query = query.where('j.salary_max', '<=', filters.max_salary);
  if (filters.experience_level !== undefined) query = query.where('j.experience_required', '<=', filters.experience_level);
  if (filters.qualification) query = query.where('j.education_required', '=', filters.qualification);
  return query;
}

function openJobs(filters: { city?: string; jobType?: string; geo?: GeoFilter }, conn: Executor = db) {
  let query = conn
    .selectFrom('jobs as j')
    .where('j.status', '=', 'open')
    .where('j.deleted_at', 'is', null)
    .where(notExpired())
    .where(employerInGoodStanding());
  if (filters.geo) query = query.where('j.id', 'in', nearbyJobIds(filters.geo));
  else if (filters.city) query = query.where('j.city', '=', filters.city);
  if (filters.jobType) query = query.where('j.job_type', '=', filters.jobType);
  return query;
}

export async function searchOpen(filters: { city?: string; jobType?: string; geo?: GeoFilter }, page: Pagination) {
  const base = openJobs(filters);
  const rowsQuery = base
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select([...columnsOf('j', PUBLIC_JOB_COLUMNS), ...EMPLOYER_SUMMARY]);
  const ordered = filters.geo
    ? rowsQuery.select(distanceKm(filters.geo).as('distance_km')).orderBy('distance_km').orderBy('j.created_at', 'desc')
    : rowsQuery.orderBy('j.created_at', 'desc');
  const [rows, count] = await Promise.all([
    ordered.limit(page.limit).offset(offsetOf(page)).execute(),
    base.select(eb => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
  ]);
  return { rows, total: count.total };
}

/**
 * One page of jobs ranked for a worker by recommend_jobs(), with the score, tier, reasons and distance it computed,
 * and when an employer invited this worker to the job.
 */
export async function recommendedFor(workerId: string, page: Pagination, filters?: FeedFilters) {
  const ranked = filters
    ? sql<RankedJob>`(${rankedWithin(workerId, filters, page)})`.as('r')
    : sql<RankedJob>`recommend_jobs(${workerId}, ${page.limit}, ${offsetOf(page)})`.as('r');
  const rows = await db
    .selectFrom('jobs as j')
    .innerJoin(ranked, 'r.job_id', 'j.id')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .leftJoin('job_invites as ji', join => join.onRef('ji.job_id', '=', 'j.id').on('ji.worker_id', '=', workerId))
    .select([
      ...columnsOf('j', PUBLIC_JOB_COLUMNS),
      ...EMPLOYER_SUMMARY,
      'r.score as match_score',
      sql<string>`public.match_tier(r.score)`.as('match_tier'),
      sql<Record<string, unknown>>`(select m.reasons from public.worker_profiles wp, lateral public.match_score(j, wp) m where wp.user_id = ${workerId})`.as('match_reasons'),
      sql<number | null>`round(r.distance_km::numeric, 1)`.as('distance_km'),
      'r.total as total_matches',
      'ji.created_at as invited_at',
    ])
    // recommend_jobs() lists open jobs; one past expiry that the daily task has not closed yet is dropped here.
    .where(notExpired())
    // The order recommend_jobs() pages in: good before close, then score plus the employer's trust points.
    .orderBy(sql`r.score >= 70`, 'desc')
    .orderBy(sql`r.score + public.employer_trust_points(j.employer_id)`, 'desc')
    .orderBy('j.created_at', 'desc')
    .orderBy('j.id')
    .execute();
  return { rows, total: rows[0]?.total_matches ?? 0 };
}

/**
 * recommend_jobs() ranks the worker's own area. When the worker has filtered the feed, the same match_score ranks the
 * filtered jobs instead, with recommend_jobs' rules: 50 or more, not already applied, a live profile (QW-04).
 */
interface RankedJob {
  job_id: string;
  score: number;
  distance_km: number | null;
  total: number;
}

function rankedWithin(workerId: string, filters: FeedFilters, page: Pagination) {
  const scored = feedJobs(filters)
    .innerJoin('worker_profiles as wp', join => join.on('wp.user_id', '=', workerId).on('wp.deleted_at', 'is', null).on('wp.verification_status', '<>', 'rejected'))
    .where(({ not, exists, selectFrom }) =>
      not(exists(selectFrom('applications as a').select('a.id').whereRef('a.job_id', '=', 'j.id').where('a.worker_id', '=', workerId).where('a.status', '!=', 'withdrawn'))),
    )
    .select([
      'j.id as job_id',
      'j.created_at',
      sql<number>`(public.match_score(j, wp)).score`.as('score'),
      sql<number>`public.employer_trust_points(j.employer_id)`.as('trust'),
      sql<number | null>`case when wp.latitude is not null and j.latitude is not null
        then public.geo_distance_km(wp.latitude::float8, wp.longitude::float8, j.latitude::float8, j.longitude::float8) end`.as('distance_km'),
    ]);
  return db
    .selectFrom(scored.as('s'))
    .select(['s.job_id', 's.score', 's.distance_km', sql<number>`count(*) over ()`.as('total')])
    .where('s.score', '>=', 50)
    .orderBy(sql`s.score >= 70`, 'desc')
    .orderBy(sql`s.score + s.trust`, 'desc')
    .orderBy('s.created_at', 'desc')
    .orderBy('s.job_id')
    .limit(page.limit)
    .offset(offsetOf(page));
}

/** When an employer invited this worker to the job, or null. */
export async function inviteTime(workerId: string, jobId: string): Promise<Date | null> {
  const row = await db.selectFrom('job_invites').select('created_at').where('worker_id', '=', workerId).where('job_id', '=', jobId).executeTakeFirst();
  return row?.created_at ?? null;
}

/** Open jobs that invited this worker, newest invite first, leaving out jobs they have since applied to. */
export function invitedJobs(workerId: string) {
  return db
    .selectFrom('job_invites as ji')
    .innerJoin('jobs as j', 'j.id', 'ji.job_id')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select([...columnsOf('j', PUBLIC_JOB_COLUMNS), ...EMPLOYER_SUMMARY, 'ji.created_at as invited_at'])
    .where('ji.worker_id', '=', workerId)
    .where('j.status', '=', 'open')
    .where('j.deleted_at', 'is', null)
    .where(notExpired())
    .where(employerInGoodStanding())
    .where(({ not, exists, selectFrom }) =>
      not(exists(selectFrom('applications as a').select('a.id').whereRef('a.job_id', '=', 'j.id').where('a.worker_id', '=', workerId).where('a.status', '!=', 'withdrawn'))),
    )
    .orderBy('ji.created_at', 'desc')
    .limit(50)
    .execute();
}

export function applicationCountsByStatus(jobId: string) {
  return db
    .selectFrom('applications')
    .select(['status', eb => eb.fn.countAll<number>().as('count')])
    .where('job_id', '=', jobId)
    .groupBy('status')
    .execute();
}

export async function countViews(jobId: string): Promise<number> {
  const row = await db
    .selectFrom('job_views')
    .select(eb => eb.fn.countAll<number>().as('views'))
    .where('job_id', '=', jobId)
    .executeTakeFirstOrThrow();
  return row.views;
}

export interface AlertFilters {
  categories: string[];
  cities: string[];
  employmentTypes: string[];
  minSalary: number | null;
  since: Date;
  /** Leave out jobs this worker already got an instant alert for. */
  notAlertedTo?: string;
}

/** Recently posted open jobs matching a worker's alert preferences. */
export function findRecentMatching(filters: AlertFilters, limit: number, conn: Executor = db) {
  let query = openJobs({}, conn)
    .select(['j.id', 'j.title', 'j.city', 'j.job_type', 'j.employment_type', 'j.salary_min', 'j.salary_max', 'j.created_at'])
    .where('j.created_at', '>=', filters.since);
  if (filters.categories.length) query = query.where('j.job_type', 'in', filters.categories);
  if (filters.cities.length) query = query.where('j.city', 'in', filters.cities);
  if (filters.employmentTypes.length) query = query.where('j.employment_type', 'in', filters.employmentTypes);
  if (filters.minSalary !== null) query = query.where('j.salary_min', '>=', filters.minSalary);
  const workerId = filters.notAlertedTo;
  if (workerId) {
    query = query.where(eb =>
      eb.not(
        eb.exists(
          eb.selectFrom('notification_outbox as o').select('o.id').where('o.user_id', '=', workerId).where('o.template', '=', 'job_alert_instant').whereRef('o.dedupe_key', '=', 'j.id'),
        ),
      ),
    );
  }
  return query.orderBy('j.created_at', 'desc').limit(limit).execute();
}
