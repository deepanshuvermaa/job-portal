import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';

/** The worker as an unlock target: must be a live worker account. */
export function findWorker(workerId: string) {
  return db
    .selectFrom('users as u')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'u.id')
    .select(['u.id', 'u.phone', 'u.role', 'u.is_active', 'wp.verification_status'])
    .where('u.id', '=', workerId)
    .where('u.deleted_at', 'is', null)
    .executeTakeFirst();
}

/** The live unlock only: an admin-revoked one is not an unlock (unlock_contact() refuses to answer it again). */
export function findUnlock(employerId: string, workerId: string) {
  return db
    .selectFrom('contact_unlocks')
    .select(['id', 'application_id'])
    .where('employer_id', '=', employerId)
    .where('worker_id', '=', workerId)
    .where('revoked_at', 'is', null)
    .executeTakeFirst();
}

/** True when an admin took this contact away from the employer, which also overrides a legacy approved connection. */
export async function isRevoked(employerId: string, workerId: string): Promise<boolean> {
  const row = await db
    .selectFrom('contact_unlocks')
    .select('id')
    .where('employer_id', '=', employerId)
    .where('worker_id', '=', workerId)
    .where('revoked_at', 'is not', null)
    .executeTakeFirst();
  return Boolean(row);
}

/** Retired connection requests: an approved one still counts as an unlocked contact. */
export async function hasApprovedConnection(employerId: string, workerId: string): Promise<boolean> {
  const row = await db
    .selectFrom('connections')
    .select('id')
    .where('employer_id', '=', employerId)
    .where('worker_id', '=', workerId)
    .where('status', '=', 'approved')
    .executeTakeFirst();
  return Boolean(row);
}

/** An application from this worker to one of this employer's jobs (a specific one when given). A withdrawn or rejected one is not a link. */
export function findApplicationOnEmployerJob(employerId: string, workerId: string, applicationId: string | null) {
  let query = db
    .selectFrom('applications as a')
    .innerJoin('jobs as j', 'j.id', 'a.job_id')
    .select('a.id')
    .where('a.worker_id', '=', workerId)
    .where('j.employer_id', '=', employerId)
    .where('a.status', 'not in', ['withdrawn', 'rejected']);
  if (applicationId) query = query.where('a.id', '=', applicationId);
  return query.limit(1).executeTakeFirst();
}

export async function employerName(employerId: string, conn: Executor): Promise<string> {
  const row = await conn.selectFrom('employer_profiles').select('business_name').where('user_id', '=', employerId).executeTakeFirst();
  return row?.business_name?.trim() || 'An employer';
}

/** Raises INSUFFICIENT_CREDITS, RATE_LIMITED or VERIFICATION_REQUIRED (free mode, unlinked worker); idempotent per (employer, worker). */
export async function unlockContact(
  call: { employerId: string; workerId: string; applicationId: string | null; dailyLimit: number; unlinkedDailyLimit: number },
  conn: Executor,
): Promise<{ unlock_id: string; already: boolean }> {
  const { rows } = await sql<{ unlock_id: string; already: boolean }>`
    select * from unlock_contact(${call.employerId}, ${call.workerId}, ${call.applicationId}, ${call.dailyLimit}, ${call.unlinkedDailyLimit})`.execute(conn);
  return rows[0];
}

const LIST_CAP = 1000;

/** Who this employer has unlocked, so list screens can show the right state without one request per card. */
export async function listWorkerIds(employerId: string): Promise<string[]> {
  const rows = await db
    .selectFrom('contact_unlocks')
    .select('worker_id')
    .where('employer_id', '=', employerId)
    .where('revoked_at', 'is', null)
    .orderBy('created_at', 'desc')
    .limit(LIST_CAP)
    .execute();
  return rows.map(r => r.worker_id);
}
