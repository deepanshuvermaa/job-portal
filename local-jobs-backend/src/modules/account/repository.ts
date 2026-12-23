import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';

export function findConsent(userId: string) {
  return db.selectFrom('users').select(['terms_version', 'terms_accepted_at', 'whatsapp_opt_in']).where('id', '=', userId).executeTakeFirst();
}

export async function setConsent(userId: string, input: { termsVersion: string; whatsappOptIn?: boolean }): Promise<void> {
  const now = new Date();
  const whatsapp = input.whatsappOptIn === undefined ? {} : { whatsapp_opt_in: input.whatsappOptIn, whatsapp_opt_in_at: now };
  await db.updateTable('users').set({ terms_version: input.termsVersion, terms_accepted_at: now, ...whatsapp }).where('id', '=', userId).execute();
}

export type DeletedBy = 'self' | 'admin';

/**
 * Blocks login at once and hides the account everywhere; the erasure job anonymises it later. `by` decides
 * whether signing in again during the grace period restores it (see restoreAccount).
 */
export async function softDeleteAccount(userId: string, conn: Executor, by: DeletedBy = 'admin', at: Date = new Date()): Promise<void> {
  // An admin removing an account already in its grace period keeps the owner's earlier request date, so erasure is not pushed back.
  await conn
    .updateTable('users')
    .set({ deleted_at: at, is_active: false, deletion_requested_at: sql<Date>`coalesce(deletion_requested_at, ${at})`, deleted_by: by })
    .where('id', '=', userId)
    .execute();
  await conn.updateTable('worker_profiles').set({ deleted_at: at }).where('user_id', '=', userId).execute();
  await conn.updateTable('employer_profiles').set({ deleted_at: at }).where('user_id', '=', userId).execute();
  await conn.updateTable('jobs').set({ deleted_at: at }).where('employer_id', '=', userId).where('deleted_at', 'is', null).execute();
}

/**
 * Undoes a self-deletion. Jobs come back only if they were hidden by the deletion itself (same timestamp), so a
 * job the employer had removed earlier stays removed.
 */
export async function restoreAccount(userId: string, deletedAt: Date, conn: Executor): Promise<void> {
  await conn
    .updateTable('users')
    .set({ deleted_at: null, is_active: sql<boolean>`banned_at is null`, deletion_requested_at: null, deleted_by: null })
    .where('id', '=', userId)
    .execute();
  await conn.updateTable('worker_profiles').set({ deleted_at: null }).where('user_id', '=', userId).where('deleted_at', '=', deletedAt).execute();
  await conn.updateTable('employer_profiles').set({ deleted_at: null }).where('user_id', '=', userId).where('deleted_at', '=', deletedAt).execute();
  await conn.updateTable('jobs').set({ deleted_at: null }).where('employer_id', '=', userId).where('deleted_at', '=', deletedAt).execute();
}

/** Jobs that can still take applications, including ones hidden by a deletion. */
export function openJobsOf(employerId: string, conn: Executor) {
  return conn.selectFrom('jobs').select(['id', 'title']).where('employer_id', '=', employerId).where('status', 'in', ['open', 'draft']).execute();
}

export async function cancelJob(jobId: string, conn: Executor): Promise<void> {
  await conn.updateTable('jobs').set({ status: 'cancelled' }).where('id', '=', jobId).execute();
}

export async function setLanguage(userId: string, language: 'en' | 'hi'): Promise<void> {
  await db.updateTable('users').set({ language }).where('id', '=', userId).execute();
}

export function dueForAnonymisation(conn: Executor, requestedBefore: Date, limit: number) {
  return conn
    .selectFrom('users')
    .select('id')
    .where('deletion_requested_at', '<=', requestedBefore)
    .where('anonymised_at', 'is', null)
    .orderBy('deletion_requested_at')
    .limit(limit)
    .execute();
}

/** A unique, unusable phone so the number is free again and the NOT NULL UNIQUE column stays valid. */
const erasedPhone = (userId: string) => `del_${createHash('sha256').update(userId).digest('hex').slice(0, 10)}`;

/**
 * Removes personal data but keeps what the law makes us keep: payments, invoices and the credit
 * ledger stay linked to the (now anonymous) user row. Reports and reviews stay as moderation
 * evidence without the person's details.
 */
export async function anonymise(userId: string, trx: Executor, at: Date): Promise<void> {
  await trx.updateTable('users').set({ phone: erasedPhone(userId), email: null, is_verified: false, anonymised_at: at }).where('id', '=', userId).execute();
  await trx
    .updateTable('worker_profiles')
    .set({
      full_name: 'Deleted user', date_of_birth: null, gender: null, address: null, city: null, pincode: null, latitude: null, longitude: null,
      aadhaar_front_url: null, aadhaar_back_url: null, aadhaar_last4: null, aadhaar_name: null, aadhaar_sha256: null, id_check: null,
      photo_url: null, profile_photo_url: null,
      resume_url: null, contact_phone: null, bio: null, skills: null, preferred_locations: null, alternate_phones: null, references: null, work_history: null,
      locality: null, languages: null, voice_intro_url: null,
    })
    .where('user_id', '=', userId)
    .execute();
  await trx
    .updateTable('employer_profiles')
    .set({
      business_name: 'Deleted business', contact_person: null, contact_phone: null, address: null, pincode: null, latitude: null, longitude: null,
      gst_number: null, pan_number: null, gst_certificate_url: null, business_license_url: null, pan_card_url: null, visiting_card_url: null,
      company_logo_url: null, profile_photo_url: null, description: null, alternate_phones: null, locality: null,
    })
    .where('user_id', '=', userId)
    .execute();
  await trx.updateTable('jobs').set({ contact_phone: null, contact_email: null }).where('employer_id', '=', userId).execute();
  await trx.updateTable('applications').set({ cover_letter: null }).where('worker_id', '=', userId).execute();
  await trx.deleteFrom('notifications').where('user_id', '=', userId).execute();
  await trx.deleteFrom('notification_outbox').where('user_id', '=', userId).execute();
  await trx.deleteFrom('push_tokens').where('user_id', '=', userId).execute();
  await trx.deleteFrom('notification_preferences').where('user_id', '=', userId).execute();
  await trx.deleteFrom('admin_user_notes').where('user_id', '=', userId).execute();
  await trx.deleteFrom('user_passwords').where('user_id', '=', userId).execute();
}

export type ErasureStep = 'assets' | 'auth';
const STEP_COLUMN = { assets: 'erasure_assets_deleted_at', auth: 'erasure_auth_deleted_at' } as const;

/**
 * Anonymised accounts with a provider step still open. Accounts whose steps keep failing go last, so one
 * stubborn account cannot starve the rest of the batch.
 */
export function pendingProviderErasure(conn: Executor, limit: number) {
  return conn
    .selectFrom('users')
    .select(['id', 'erasure_assets_deleted_at', 'erasure_auth_deleted_at'])
    .where('anonymised_at', 'is not', null)
    .where(eb => eb.or([eb('erasure_assets_deleted_at', 'is', null), eb('erasure_auth_deleted_at', 'is', null)]))
    .orderBy('erasure_failures')
    .orderBy('anonymised_at')
    .limit(limit)
    .execute();
}

/** Records that a provider step finished, so no later run repeats it. */
export async function markErasureStepDone(conn: Executor, userId: string, step: ErasureStep, at: Date): Promise<void> {
  await conn.updateTable('users').set({ [STEP_COLUMN[step]]: at, erasure_error: null }).where('id', '=', userId).execute();
}

export async function recordErasureFailure(conn: Executor, userId: string, message: string): Promise<void> {
  await conn
    .updateTable('users')
    .set({ erasure_failures: sql`erasure_failures + 1`, erasure_error: message.slice(0, 500) })
    .where('id', '=', userId)
    .execute();
}
