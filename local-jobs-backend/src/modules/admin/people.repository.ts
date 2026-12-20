/** Writes behind the User 360 actions: verification reset, media removal, posting pause, contact revoke and notes. */
import { sql, type Updateable } from 'kysely';
import { type Executor } from '../../platform/db/db';
import type { EmployerProfiles, WorkerProfiles } from '../../platform/db/database.types';
import type { MediaKind } from './people.schemas';

type ProfileTable = 'worker_profiles' | 'employer_profiles';

/** The profile columns each kind of media lives in. A photo is stored twice on a worker, so both go. */
export const MEDIA_COLUMNS: Record<'worker' | 'employer', Partial<Record<MediaKind, readonly string[]>>> = {
  worker: {
    photo: ['photo_url', 'profile_photo_url'],
    voice_intro: ['voice_intro_url'],
    resume: ['resume_url'],
    aadhaar_front: ['aadhaar_front_url'],
    aadhaar_back: ['aadhaar_back_url'],
  },
  employer: {
    logo: ['company_logo_url'],
    photo: ['profile_photo_url'],
    gst_certificate: ['gst_certificate_url'],
    business_license: ['business_license_url'],
    pan_card: ['pan_card_url'],
    visiting_card: ['visiting_card_url'],
  },
};

export async function resetVerification(table: ProfileTable, userId: string, conn: Executor): Promise<{ from: string } | null> {
  const before = await conn
    .selectFrom(table)
    .select('verification_status')
    .where('user_id', '=', userId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (!before) return null;
  if (before.verification_status !== 'pending') {
    await conn
      .updateTable(table)
      .set({ verification_status: 'pending', rejection_code: null, rejection_reason: null })
      .where('user_id', '=', userId)
      .execute();
    await conn.updateTable('users').set({ is_verified: false }).where('id', '=', userId).execute();
  }
  return { from: before.verification_status };
}

/** Unlinks the stored file. The asset stays at the provider until the account is erased; nothing links to it any more. */
export async function clearMedia(role: 'worker' | 'employer', userId: string, columns: readonly string[], conn: Executor): Promise<boolean> {
  const table: ProfileTable = role === 'worker' ? 'worker_profiles' : 'employer_profiles';
  const row = await conn
    .selectFrom(table)
    .selectAll()
    .where('user_id', '=', userId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (!row) return false;
  const present = columns.some(column => (row as unknown as Record<string, unknown>)[column] != null);
  if (!present) return false;
  const cleared = Object.fromEntries(columns.map(column => [column, null]));
  const extra = role === 'worker' && columns.includes('resume_url') ? { has_resume: false } : {};
  await conn
    .updateTable(table)
    .set({ ...cleared, ...extra } as Updateable<WorkerProfiles> & Updateable<EmployerProfiles>)
    .where('user_id', '=', userId)
    .execute();
  return true;
}

/** Returns what changed: true when the pause was switched, false when the employer was already in that state, null without a profile. */
export async function setPostingSuspended(userId: string, suspended: boolean, conn: Executor): Promise<boolean | null> {
  const before = await conn
    .selectFrom('employer_profiles')
    .select('posting_suspended_at')
    .where('user_id', '=', userId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (!before) return null;
  if ((before.posting_suspended_at !== null) === suspended) return false;
  await conn
    .updateTable('employer_profiles')
    .set({ posting_suspended_at: suspended ? new Date() : null })
    .where('user_id', '=', userId)
    .execute();
  return true;
}

export function lockUnlock(unlockId: string, conn: Executor) {
  return conn
    .selectFrom('contact_unlocks')
    .select(['id', 'employer_id', 'worker_id', 'paid', 'credits_spent', 'revoked_at'])
    .where('id', '=', unlockId)
    .forUpdate()
    .executeTakeFirst();
}

/** The same per-employer lock unlock_contact() takes, so a revoke cannot interleave with a new unlock. */
export async function lockEmployerUnlocks(employerId: string, conn: Executor): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${'contact_unlock:' + employerId}, 0))`.execute(conn);
}

export function setUnlockRevoked(unlockId: string, adminId: string | null, conn: Executor) {
  return conn
    .updateTable('contact_unlocks')
    .set({ revoked_at: adminId ? new Date() : null, revoked_by: adminId })
    .where('id', '=', unlockId)
    .execute();
}

/** Why a credit cannot go back for this unlock, or null when it can: the ledger says what was really spent and returned. */
export async function refundBlocker(
  unlock: { id: string; employer_id: string; worker_id: string },
  conn: Executor,
): Promise<'not_spent' | 'already_refunded' | null> {
  const { rows } = await sql<{ spent: boolean; refunded: boolean }>`
    select
      exists (select 1 from credit_ledger where reason = 'contact_unlock' and ref_id = ${unlock.employer_id + ':' + unlock.worker_id}) as spent,
      exists (select 1 from credit_ledger where reason = 'admin_refund' and ref_id = ${unlock.id})
        or exists (
          select 1 from credit_ledger l join scheduled_interviews i on i.id::text = l.ref_id
           where l.reason = 'no_show_refund' and i.employer_id = ${unlock.employer_id} and i.worker_id = ${unlock.worker_id}
        ) as refunded`.execute(conn);
  if (!rows[0]?.spent) return 'not_spent';
  return rows[0].refunded ? 'already_refunded' : null;
}

/** The only way the console returns a credit: the ledger function, keyed on the unlock so it can happen once. */
export async function refundCredit(employerId: string, unlockId: string, conn: Executor): Promise<void> {
  await sql`select public.refund_credit(${employerId}, 'admin_refund', ${unlockId})`.execute(conn);
}

export async function hasAdminRefund(unlockId: string, conn: Executor): Promise<boolean> {
  const row = await conn.selectFrom('credit_ledger').select('id').where('reason', '=', 'admin_refund').where('ref_id', '=', unlockId).executeTakeFirst();
  return Boolean(row);
}

export async function nameOf(userId: string, conn: Executor): Promise<string> {
  const row = await conn
    .selectFrom('users as u')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'u.id')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'u.id')
    .select(sql<string | null>`coalesce(wp.full_name, ep.business_name)`.as('name'))
    .where('u.id', '=', userId)
    .executeTakeFirst();
  return row?.name?.trim() || 'a worker';
}

export function insertNote(userId: string, adminId: string, note: string, conn: Executor) {
  return conn.insertInto('admin_user_notes').values({ user_id: userId, admin_id: adminId, note }).returning(['id', 'note', 'created_at']).executeTakeFirstOrThrow();
}
