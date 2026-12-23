import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import type { JsonValue } from '../../platform/db/database.types';

export interface VerificationDecision {
  status: 'approved' | 'rejected';
  /** The preset (REJECTION_REASONS); `note` is the admin's own words. Both are cleared on approval. */
  code: string | null;
  note: string | null;
  adminId: string;
}

/** Returns the status the profile had before, or null when there is no such profile. */
export async function setVerification(
  table: 'worker_profiles' | 'employer_profiles',
  userId: string,
  decision: VerificationDecision,
  conn: Executor,
): Promise<{ from: string | null } | null> {
  const before = await conn
    .selectFrom(table)
    .select('verification_status')
    .where('user_id', '=', userId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (!before) return null;
  await conn
    .updateTable(table)
    .set({
      verification_status: decision.status,
      rejection_code: decision.code,
      rejection_reason: decision.note,
      verified_by: decision.adminId,
      verified_at: new Date(),
    })
    .where('user_id', '=', userId)
    .execute();
  await conn.updateTable('users').set({ is_verified: decision.status === 'approved' }).where('id', '=', userId).execute();
  return { from: before.verification_status };
}

export async function dashboardCounts() {
  const { rows } = await sql<{
    totalWorkers: number;
    totalEmployers: number;
    totalJobs: number;
    totalApplications: number;
    pendingVerifications: number;
  }>`
    select
      (select count(*) from worker_profiles where deleted_at is null) as "totalWorkers",
      (select count(*) from employer_profiles where deleted_at is null) as "totalEmployers",
      (select count(*) from jobs where deleted_at is null) as "totalJobs",
      (select count(*) from applications) as "totalApplications",
      (select count(*) from worker_profiles where deleted_at is null and verification_status = 'pending') as "pendingVerifications"`.execute(db);
  return rows[0];
}

export function findAccount(userId: string) {
  return db.selectFrom('users').select(['id', 'role', 'phone', 'deleted_at', 'deleted_by', 'anonymised_at']).where('id', '=', userId).executeTakeFirst();
}

/**
 * Records a ban or an unban. banned_at is what survives a restore; is_active follows it, except on an account that
 * is deleted (in its grace period), which must stay inactive until its owner restores it.
 */
export async function setBanned(userId: string, banned: boolean, conn: Executor = db): Promise<void> {
  await conn
    .updateTable('users')
    .set(eb => ({
      banned_at: banned ? new Date() : null,
      is_active: eb.case().when('deleted_at', 'is', null).then(!banned).else(eb.ref('is_active')).end(),
    }))
    .where('id', '=', userId)
    .execute();
}

export interface AuditEntry {
  /** Null for actions the system takes on its own, such as asking for re-verification. */
  adminId: string | null;
  action: string;
  targetType: 'user' | 'job' | 'connection' | 'application' | 'report' | 'review' | 'setting' | 'testimonial';
  targetId: string;
  details?: Record<string, JsonValue>;
  ip?: string;
  userAgent?: string;
}

export async function audit(entry: AuditEntry, conn: Executor = db): Promise<void> {
  await conn
    .insertInto('admin_logs')
    .values({
      admin_id: entry.adminId,
      action: entry.action,
      target_type: entry.targetType,
      target_id: entry.targetId,
      target_user_id: entry.targetType === 'user' ? entry.targetId : null,
      target_job_id: entry.targetType === 'job' ? entry.targetId : null,
      details: entry.details ? JSON.stringify(entry.details) : null,
      ip_address: entry.ip ?? null,
      user_agent: entry.userAgent ?? null,
    })
    .execute();
}
