import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import { offsetOf, type Pagination } from '../../platform/http/pagination';
import type { QueueName } from './schemas';


/** Reports still waiting for a decision; `reviewed` has been read but not closed, so it is not a decision either. */
const OPEN_REPORT_STATUSES = ['pending', 'investigating'];

/** "Jobs to check": live jobs carrying moderation reasons, plus any legacy job still waiting as a draft. */
const FLAGGED_JOBS = sql`(status = 'draft' or (status = 'open' and cardinality(moderation_reasons) > 0))`;

type Counts = Record<QueueName, { total: number; oldest: Date | null }>;

/** Count and oldest-waiting time of each queue in one round trip, for the overview tiles. */
export async function summary(): Promise<Counts> {
  const { rows } = await sql<{ queue: QueueName; total: number; oldest: Date | null }>`
    select 'employer_verification' as queue, count(*)::int as total, min(case when verified_at is not null then updated_at else created_at end) as oldest
      from employer_profiles where verification_status = 'pending' and deleted_at is null
    union all
    select 'worker_id_check', count(*)::int, min(created_at)
      from worker_profiles where verification_status = 'pending' and aadhaar_front_url is not null and deleted_at is null
    union all
    select 'flagged_jobs', count(*)::int, min(created_at) from jobs where ${FLAGGED_JOBS} and deleted_at is null
    union all
    select 'reports', count(*)::int, min(created_at) from reports where status in ('pending', 'investigating')`.execute(db);
  return Object.fromEntries(rows.map(r => [r.queue, { total: r.total, oldest: r.oldest }])) as Counts;
}

/** Oldest first: the queue is worked from the top, so the item closest to breaching its SLA is first. */
export function employerQueue(page: Pagination) {
  const waitingSince = sql<Date>`case when p.verified_at is not null then p.updated_at else p.created_at end`;
  return db
    .selectFrom('employer_profiles as p')
    .innerJoin('users as u', 'u.id', 'p.user_id')
    .select([
      'p.user_id as id', 'p.user_id', 'p.business_name', 'p.business_type', 'p.city', 'p.state', 'p.gst_number', 'p.pan_number',
      'p.gst_certificate_url', 'p.business_license_url', 'p.pan_card_url', 'u.phone',
      sql<boolean>`p.verified_at is not null`.as('is_reverification'),
      waitingSince.as('queued_at'),
    ])
    .where('p.verification_status', '=', 'pending')
    .where('p.deleted_at', 'is', null)
    .orderBy(waitingSince)
    .limit(page.limit)
    .offset(offsetOf(page))
    .execute();
}

/**
 * Workers who sent an ID and were not approved by the automatic check (aadhaar-ocr.task): `id_check` says why, or is null
 * while the check is still running. A worker who has not sent an ID has nothing to check and is not listed.
 */
export function workerQueue(page: Pagination) {
  return db
    .selectFrom('worker_profiles as p')
    .innerJoin('users as u', 'u.id', 'p.user_id')
    .select([
      'p.user_id as id', 'p.user_id', 'p.full_name', 'p.city', 'p.state', 'p.aadhaar_last4', 'p.aadhaar_name', 'p.id_check', 'p.ocr_verified', 'p.photo_url',
      'p.aadhaar_front_url', 'p.aadhaar_back_url', 'p.resume_url', 'u.phone', 'p.created_at as queued_at',
    ])
    .where('p.verification_status', '=', 'pending')
    .where('p.aadhaar_front_url', 'is not', null)
    .where('p.deleted_at', 'is', null)
    .orderBy('p.created_at')
    .limit(page.limit)
    .offset(offsetOf(page))
    .execute();
}

export function jobQueue(page: Pagination) {
  return db
    .selectFrom('jobs as j')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select([
      'j.id', 'j.employer_id', 'j.title', 'j.description', 'j.city', 'j.salary_min', 'j.salary_max', 'j.salary_type',
      'j.moderation_reasons', 'j.moderation_phrases', 'j.status',
      'ep.business_name', 'ep.verification_status as employer_verification', 'j.created_at as queued_at',
    ])
    .where(sql<boolean>`(j.status = 'draft' or (j.status = 'open' and cardinality(j.moderation_reasons) > 0))`)
    .where('j.deleted_at', 'is', null)
    // Wording that matched a scam phrase first, then oldest first.
    .orderBy(sql`('risky_phrase' = any(j.moderation_reasons))`, 'desc')
    .orderBy('j.created_at')
    .limit(page.limit)
    .offset(offsetOf(page))
    .execute();
}

export function reportQueue(page: Pagination) {
  return db
    .selectFrom('reports as r')
    .leftJoin('users as ru', 'ru.id', 'r.reporter_id')
    .leftJoin('worker_profiles as rwp', 'rwp.user_id', 'r.reporter_id')
    .leftJoin('employer_profiles as rep', 'rep.user_id', 'r.reporter_id')
    .leftJoin('worker_profiles as twp', 'twp.user_id', 'r.reported_user_id')
    .leftJoin('employer_profiles as tep', 'tep.user_id', 'r.reported_user_id')
    .leftJoin('jobs as j', 'j.id', 'r.reported_job_id')
    .select([
      'r.id', 'r.reason', 'r.description', 'r.status', 'r.reported_user_id', 'r.reported_job_id', 'j.title as reported_job_title',
      'j.status as reported_job_status', 'ru.phone as reporter_phone', 'r.created_at as queued_at',
      sql<string | null>`coalesce(rwp.full_name, rep.business_name)`.as('reporter_name'),
      sql<string | null>`coalesce(twp.full_name, tep.business_name)`.as('reported_user_name'),
    ])
    .where('r.status', 'in', OPEN_REPORT_STATUSES)
    .orderBy('r.created_at')
    .limit(page.limit)
    .offset(offsetOf(page))
    .execute();
}

export async function decideProfiles(
  table: 'employer_profiles' | 'worker_profiles',
  ids: string[],
  decision: { status: 'approved' | 'rejected'; code: string | null; note: string | null; adminId: string },
  trx: Executor,
): Promise<string[]> {
  const rows = await trx
    .updateTable(table)
    .set({
      verification_status: decision.status,
      rejection_code: decision.code,
      rejection_reason: decision.note,
      verified_by: decision.adminId,
      verified_at: new Date(),
    })
    .where('user_id', 'in', ids)
    .where('verification_status', '=', 'pending')
    .where('deleted_at', 'is', null)
    .returning('user_id')
    .execute();
  const done = rows.flatMap(r => (r.user_id ? [r.user_id] : []));
  if (done.length > 0) await trx.updateTable('users').set({ is_verified: decision.status === 'approved' }).where('id', 'in', done).execute();
  return done;
}

export async function decideReports(ids: string[], decision: { resolve: boolean; notes: string | null; adminId: string }, trx: Executor) {
  const open = await trx
    .selectFrom('reports')
    .select(['id', 'status', 'reporter_id'])
    .where('id', 'in', ids)
    .where('status', 'in', OPEN_REPORT_STATUSES)
    .forUpdate()
    .execute();
  if (open.length === 0) return [];
  await trx
    .updateTable('reports')
    .set({ status: decision.resolve ? 'resolved' : 'dismissed', admin_notes: decision.notes, resolved_by: decision.adminId, resolved_at: new Date() })
    .where('id', 'in', open.map(r => r.id))
    .execute();
  return open.map(r => ({ id: r.id, from: r.status, reporter_id: r.reporter_id }));
}
