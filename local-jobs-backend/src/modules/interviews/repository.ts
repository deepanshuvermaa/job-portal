import { sql, type Insertable } from 'kysely';
import pg from 'pg';
import { columnsOf, db, type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import type { ScheduledInterviews } from '../../platform/db/database.types';

const OPEN_INTERVIEW_INDEX = 'uq_scheduled_interviews_open_per_application';

const INTERVIEW_COLUMNS = [
  'id',
  'application_id',
  'worker_id',
  'employer_id',
  'job_id',
  'interview_type',
  'scheduled_at',
  'duration_minutes',
  'location',
  'meeting_link',
  'notes',
  'status',
  'worker_response',
  'responded_at',
  'reschedule_note',
  'created_at',
  'updated_at',
] as const;

/**
 * Booking an interview shares the worker's contact, so it goes through unlock_contact(): one credit buys
 * the contact for good (a second booking, or a later unlock, is free). Raises INSUFFICIENT_CREDITS or RATE_LIMITED.
 */
export async function unlockContactFor(employerId: string, workerId: string, applicationId: string, conn: Executor): Promise<void> {
  await sql`select * from unlock_contact(${employerId}, ${workerId}, ${applicationId})`.execute(conn);
}

/** Once a hire is final, interviews still open for that application are done; nothing is refunded. */
export async function completeOpenForApplication(applicationId: string, conn: Executor): Promise<void> {
  await conn
    .updateTable('scheduled_interviews')
    .set({ status: 'completed', updated_at: sql`now()` })
    .where('application_id', '=', applicationId)
    .where('status', '=', 'scheduled')
    .execute();
}

/** The applications closed without either side cancelling; their open interviews go with them, with no refund. */
export async function cancelOpenForApplications(applicationIds: string[], conn: Executor): Promise<void> {
  if (applicationIds.length === 0) return;
  await conn
    .updateTable('scheduled_interviews')
    .set({ status: 'cancelled', updated_at: sql`now()` })
    .where('application_id', 'in', applicationIds)
    .where('status', '=', 'scheduled')
    .execute();
}

/** A second scheduled interview for one application hits the partial unique index and is told so (QE-04). */
export async function insert(values: Insertable<ScheduledInterviews>, conn: Executor) {
  try {
    return await conn.insertInto('scheduled_interviews').values(values).returning(INTERVIEW_COLUMNS).executeTakeFirstOrThrow();
  } catch (err) {
    if (err instanceof pg.DatabaseError && err.code === '23505' && err.constraint === OPEN_INTERVIEW_INDEX) {
      throw new AppError('INTERVIEW_ALREADY_SCHEDULED', 409, 'This worker already has an interview booked. Change or cancel it first.');
    }
    throw err;
  }
}

export function listFor(filter: { workerId?: string; employerId?: string }, limit: number) {
  let query = db
    .selectFrom('scheduled_interviews as i')
    .leftJoin('jobs as j', 'j.id', 'i.job_id')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'i.worker_id')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'i.employer_id')
    .select([
      ...columnsOf('i', INTERVIEW_COLUMNS),
      'j.title as job_title',
      'j.city as job_city',
      'wp.full_name as worker_name',
      'wp.city as worker_city',
      'wp.photo_url as worker_photo_url',
      'ep.business_name as employer_name',
      'ep.city as employer_city',
    ]);
  if (filter.workerId) query = query.where('i.worker_id', '=', filter.workerId);
  if (filter.employerId) query = query.where('i.employer_id', '=', filter.employerId);
  return query.orderBy('i.scheduled_at', 'asc').limit(limit).execute();
}

export function findDetail(interviewId: string) {
  return db
    .selectFrom('scheduled_interviews as i')
    .leftJoin('jobs as j', 'j.id', 'i.job_id')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'i.worker_id')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'i.employer_id')
    .innerJoin('users as wu', 'wu.id', 'i.worker_id')
    .innerJoin('users as eu', 'eu.id', 'i.employer_id')
    .select([
      ...columnsOf('i', INTERVIEW_COLUMNS),
      'j.title as job_title',
      'j.city as job_city',
      'j.employment_type as job_employment_type',
      'wp.full_name as worker_name',
      'wp.city as worker_city',
      'wp.state as worker_state',
      'wp.photo_url as worker_photo_url',
      'wp.skills as worker_skills',
      'ep.business_name as employer_name',
      'ep.city as employer_city',
      'ep.state as employer_state',
      'wu.phone as worker_phone',
      'eu.phone as employer_phone',
    ])
    .where('i.id', '=', interviewId)
    .executeTakeFirst();
}

/** The employer marks a scheduled interview done; any other state is left alone. */
export function markCompleted(interviewId: string, employerId: string) {
  return db
    .updateTable('scheduled_interviews')
    .set({ status: 'completed' })
    .where('id', '=', interviewId)
    .where('employer_id', '=', employerId)
    .where('status', '=', 'scheduled')
    .returning(['id', 'worker_id'])
    .executeTakeFirst();
}

export interface RefundOutcome {
  refunded: boolean;
  /** Set by report_no_show only: why no credit came back. */
  refund_skipped?: 'monthly_limit' | 'nothing_paid' | 'already_refunded' | null;
  worker_id: string;
  job_id: string | null;
}

/** cancel_interview(): the status change and the credit refund share one transaction. Idempotent. */
export async function cancel(interviewId: string, employerId: string, conn: Executor): Promise<RefundOutcome> {
  const { rows } = await sql<RefundOutcome>`select * from cancel_interview(${interviewId}::uuid, ${employerId})`.execute(conn);
  return rows[0];
}

/** report_no_show(): 48 hour window; always records the no-show, refunds once and at most twice a month. Idempotent. */
export async function markNoShow(interviewId: string, employerId: string, conn: Executor): Promise<RefundOutcome> {
  const { rows } = await sql<RefundOutcome>`select * from report_no_show(${interviewId}::uuid, ${employerId})`.execute(conn);
  return rows[0];
}

/** The worker's answer, recorded only while the interview is still ahead and scheduled. */
export function recordResponse(interviewId: string, workerId: string, response: string, note: string | null, conn: Executor) {
  return conn
    .updateTable('scheduled_interviews')
    .set({ worker_response: response, responded_at: new Date(), reschedule_note: response === 'reschedule_requested' ? note : null })
    .where('id', '=', interviewId)
    .where('worker_id', '=', workerId)
    .where('status', '=', 'scheduled')
    .where('scheduled_at', '>', new Date())
    .returning(['id', 'employer_id', 'job_id'])
    .executeTakeFirst();
}

/** Who is on an interview and what it is about, for notification text. */
export function findParties(interviewId: string, conn: Executor = db) {
  return conn
    .selectFrom('scheduled_interviews as i')
    .leftJoin('jobs as j', 'j.id', 'i.job_id')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'i.worker_id')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'i.employer_id')
    .select(['i.worker_id', 'i.employer_id', 'j.title as job_title', 'wp.full_name as worker_name', 'ep.business_name as employer_name'])
    .where('i.id', '=', interviewId)
    .executeTakeFirst();
}

/** The newest interview of each application, for the application timeline. */
export function latestForApplications(applicationIds: string[]) {
  if (applicationIds.length === 0) return Promise.resolve([]);
  return db
    .selectFrom('scheduled_interviews')
    .select(['id', 'application_id', 'scheduled_at', 'status', 'worker_response'])
    .distinctOn('application_id')
    .where('application_id', 'in', applicationIds)
    .orderBy('application_id')
    .orderBy('scheduled_at', 'desc')
    .execute();
}

/** Scheduled interviews whose slot falls in (from, to] and that the worker has not declined: the reminder job's input. */
export function scheduledBetween(conn: Executor, from: Date, to: Date) {
  return conn
    .selectFrom('scheduled_interviews as i')
    .leftJoin('jobs as j', 'j.id', 'i.job_id')
    .select(['i.id', 'i.worker_id', 'i.employer_id', 'i.scheduled_at', 'j.title as job_title'])
    .where('i.status', '=', 'scheduled')
    .where('i.worker_response', '<>', 'declined')
    .where('i.scheduled_at', '>', from)
    .where('i.scheduled_at', '<=', to)
    .execute();
}
