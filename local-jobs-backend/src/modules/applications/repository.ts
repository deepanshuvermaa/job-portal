import { sql, type Updateable } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import { offsetOf, withTotal, type Pagination } from '../../platform/http/pagination';
import type { ApplicationClosedReason, ApplicationStatus } from '../../domain/constants';
import type { Applications } from '../../platform/db/database.types';

/** Creates the application atomically (open job, no duplicate, daily limit) via the SQL function. */
export async function applyToJob(input: {
  jobId: string;
  workerId: string;
  coverLetter: string | null;
  expectedSalary: number | null;
  dailyLimit: number;
}, conn: Executor = db): Promise<string> {
  const { rows } = await sql<{ id: string }>`
    select apply_to_job(${input.jobId}, ${input.workerId}, ${input.coverLetter}, ${input.expectedSalary}, ${input.dailyLimit}) as id`.execute(conn);
  return rows[0].id;
}

export interface HireResult {
  outcome: 'waiting' | 'hired' | 'lapsed';
  newly_confirmed: boolean;
  worker_id: string;
  employer_id: string;
  job_id: string;
  job_filled: boolean;
}

/** One side's hire confirmation; see confirm_hire() (migration 20261220030300). Idempotent per side. */
export async function confirmHire(applicationId: string, actorId: string, conn: Executor): Promise<HireResult> {
  const { rows } = await sql<HireResult>`select * from confirm_hire(${applicationId}, ${actorId})`.execute(conn);
  return rows[0];
}

/** Epoch milliseconds of the application's last apply, which tells a first application from a re-apply. */
export async function appliedAt(applicationId: string, conn: Executor): Promise<number> {
  const row = await conn.selectFrom('applications').select('applied_at').where('id', '=', applicationId).executeTakeFirstOrThrow();
  return row.applied_at?.getTime() ?? 0;
}

export async function workerName(workerId: string, conn: Executor = db): Promise<string> {
  const row = await conn.selectFrom('worker_profiles').select('full_name').where('user_id', '=', workerId).executeTakeFirst();
  return row?.full_name?.trim() || 'Candidate';
}

export async function employerName(employerId: string, conn: Executor = db): Promise<string> {
  const row = await conn.selectFrom('employer_profiles').select('business_name').where('user_id', '=', employerId).executeTakeFirst();
  return row?.business_name ?? 'Employer';
}

const TIMELINE_COLUMNS = ['a.hired_at', 'a.hire_confirmed_by_employer_at', 'a.hire_confirmed_by_worker_at'] as const;

export function listForWorker(workerId: string, page: Pagination) {
  const base = db.selectFrom('applications as a').where('a.worker_id', '=', workerId);
  const rows = base
    .innerJoin('jobs as j', 'j.id', 'a.job_id')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select([
      'a.id',
      'a.job_id',
      'a.worker_id',
      'a.status',
      'a.cover_letter',
      'a.expected_salary',
      'a.applied_at',
      'a.status_updated_at',
      'a.created_at',
      'a.closed_reason',
      ...TIMELINE_COLUMNS,
      'j.title as job_title',
      'j.city as job_city',
      'j.employment_type as job_employment_type',
      'j.salary_min as job_salary_min',
      'j.salary_max as job_salary_max',
      'j.salary_type as job_salary_type',
      'j.employer_id as job_employer_id',
      'j.status as job_status',
      'ep.business_name as employer_name',
    ])
    .orderBy('a.created_at', 'desc')
    .orderBy('a.id', 'desc')
    .limit(page.limit)
    .offset(offsetOf(page))
    .execute();
  return withTotal(rows, base.select(eb => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow());
}

/** Marks the worker's own live application withdrawn; returns its job id, or null when there is nothing to withdraw. */
export async function withdraw(applicationId: string, workerId: string, conn: Executor): Promise<string | null> {
  const row = await conn
    .updateTable('applications')
    .set({ status: 'withdrawn', status_updated_at: sql`now()`, updated_at: sql`now()` })
    .where('id', '=', applicationId)
    .where('worker_id', '=', workerId)
    .where('status', 'not in', ['withdrawn', 'hired'])
    .returning('job_id')
    .executeTakeFirst();
  return row?.job_id ?? null;
}

/** The worker's application to this job in any state, so the job page can tell "applied" from "withdrew". */
export async function statusFor(workerId: string, jobId: string): Promise<ApplicationStatus | null> {
  const row = await db
    .selectFrom('applications')
    .select('status')
    .where('worker_id', '=', workerId)
    .where('job_id', '=', jobId)
    .executeTakeFirst();
  return (row?.status as ApplicationStatus | undefined) ?? null;
}

export async function findOwnStatus(applicationId: string, workerId: string, conn: Executor): Promise<string | undefined> {
  const row = await conn.selectFrom('applications').select('status').where('id', '=', applicationId).where('worker_id', '=', workerId).executeTakeFirst();
  return row?.status;
}

/**
 * Clears the employer's hire confirmation where the worker has not answered since `cutoff`, and returns
 * the applications so the employer can be told. The application itself stays shortlisted.
 */
export function lapseStaleOffers(cutoff: Date, conn: Executor) {
  return conn
    .updateTable('applications as a')
    .from('jobs as j')
    .set({ hire_confirmed_by_employer_at: null, updated_at: sql`now()` })
    .whereRef('j.id', '=', 'a.job_id')
    .where('a.status', 'in', ['pending', 'shortlisted'])
    .where('a.hire_confirmed_by_worker_at', 'is', null)
    .where('a.hire_confirmed_by_employer_at', '<', cutoff)
    .returning(['a.id', 'a.job_id', 'a.worker_id', 'j.employer_id', 'j.title as job_title'])
    .execute();
}

/** Applicants (a withdrawn one stays, read-only, so the employer sees who left) with the worker fields an employer may see before unlocking contact. */
export function listActiveForJob(jobId: string, page: Pagination) {
  const base = db.selectFrom('applications as a').where('a.job_id', '=', jobId).where('a.status', '<>', 'rejected');
  const rows = base
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'a.worker_id')
    .select([
      'a.id',
      'a.job_id',
      'a.worker_id',
      'a.status',
      'a.cover_letter',
      'a.expected_salary',
      'a.employer_notes',
      'a.applied_at',
      'a.status_updated_at',
      'a.created_at',
      ...TIMELINE_COLUMNS,
      'wp.full_name',
      'wp.city',
      'wp.state',
      'wp.skills',
      'wp.experience_years',
      'wp.photo_url',
      'wp.bio',
      'wp.minimum_salary',
      'wp.joining_days',
      'wp.verification_status',
    ])
    .orderBy('a.created_at', 'desc')
    .orderBy('a.id', 'desc')
    .limit(page.limit)
    .offset(offsetOf(page))
    .execute();
  return withTotal(rows, base.select(eb => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow());
}

/** Applications with the owning employer of their job, for ownership checks. */
export function findWithEmployer(applicationIds: string[]) {
  return db
    .selectFrom('applications as a')
    .innerJoin('jobs as j', 'j.id', 'a.job_id')
    .select(['a.id', 'a.worker_id', 'a.job_id', 'a.status', 'j.employer_id', 'j.title as job_title'])
    .where('a.id', 'in', applicationIds)
    .execute();
}

/**
 * Closes every application of the job that is still waiting (pending or shortlisted, an offer included)
 * and returns them, so the caller can tell each worker. Hired and withdrawn applications are left alone.
 */
export function closeOpenForJob(jobId: string, reason: ApplicationClosedReason, conn: Executor) {
  return conn
    .updateTable('applications')
    .set({ status: 'rejected', closed_reason: reason, status_updated_at: sql`now()`, updated_at: sql`now()` })
    .where('job_id', '=', jobId)
    .where('status', 'in', ['pending', 'shortlisted'])
    .returning(['id', 'worker_id'])
    .execute();
}

/** Booking an interview moves a fresh application to shortlisted; later states are left alone. */
export async function shortlistIfPending(applicationId: string, conn: Executor): Promise<void> {
  await conn
    .updateTable('applications')
    .set({ status: 'shortlisted', status_updated_at: sql`now()` })
    .where('id', '=', applicationId)
    .where('status', '=', 'pending')
    .execute();
}

/** States the employer can no longer change: the worker withdrew, or both sides confirmed the hire. */
const SETTLED_STATUSES = ['withdrawn', 'hired'] as const;
export type SettledStatus = (typeof SETTLED_STATUSES)[number];

/**
 * The employer's status change, re-checked in the WHERE clause so a withdraw or a hire that lands after the caller's
 * read is not overwritten (#8): a waiting UPDATE re-reads the row once the other transaction commits. Returns null when
 * the change was made, else the settled status that stopped it.
 */
export async function updateUnlessSettled(applicationId: string, values: Updateable<Applications>, conn: Executor): Promise<SettledStatus | null> {
  const rows = await conn.updateTable('applications').set(values).where('id', '=', applicationId).where('status', 'not in', SETTLED_STATUSES).returning('id').execute();
  if (rows.length > 0) return null;
  const row = await conn.selectFrom('applications').select('status').where('id', '=', applicationId).executeTakeFirst();
  return row?.status === 'hired' ? 'hired' : 'withdrawn';
}

export async function findHired(jobId: string, workerId: string) {
  return db
    .selectFrom('applications')
    .select('id')
    .where('job_id', '=', jobId)
    .where('worker_id', '=', workerId)
    .where('status', '=', 'hired')
    .executeTakeFirst();
}
