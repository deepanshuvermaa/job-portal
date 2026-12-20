import { sql, type Insertable, type Updateable } from 'kysely';
import { columnsOf, db, type Executor } from '../../platform/db/db';
import type { EmployerProfiles } from '../../platform/db/database.types';

/** What an employer sees of their own profile. Documents come back as stored (`cld:` refs or URLs). */
const OWN_PROFILE_COLUMNS = [
  'id',
  'user_id',
  'business_name',
  'business_type',
  'contact_person',
  'contact_phone',
  'address',
  'city',
  'state',
  'pincode',
  'locality',
  'gst_number',
  'pan_number',
  'gst_certificate_url',
  'business_license_url',
  'pan_card_url',
  'visiting_card_url',
  'company_logo_url',
  'description',
  'industry',
  'employee_count',
  'verification_status',
  'rejection_code',
  'rejection_reason',
  'verified_at',
  'auto_approve_jobs',
  'average_rating',
  'total_ratings',
  'total_hires',
  'created_at',
  'updated_at',
] as const;

export type EmployerDocumentColumn =
  | 'gst_certificate_url'
  | 'business_license_url'
  | 'pan_card_url'
  | 'visiting_card_url'
  | 'company_logo_url';

export function findOwnProfile(userId: string) {
  return db
    .selectFrom('employer_profiles as p')
    .innerJoin('users as u', 'u.id', 'p.user_id')
    .select([...columnsOf('p', OWN_PROFILE_COLUMNS), 'u.phone as account_phone'])
    .where('p.user_id', '=', userId)
    .where('p.deleted_at', 'is', null)
    .executeTakeFirst();
}

export async function hasProfile(userId: string, conn: Executor = db): Promise<boolean> {
  const row = await conn.selectFrom('employer_profiles').select('id').where('user_id', '=', userId).executeTakeFirst();
  return Boolean(row);
}

/** Used by job creation to decide between `draft` and auto-approved `open`. */
export function findModeration(userId: string) {
  return db
    .selectFrom('employer_profiles')
    .select(['verification_status', 'auto_approve_jobs'])
    .where('user_id', '=', userId)
    .executeTakeFirst();
}

export async function insertProfile(values: Insertable<EmployerProfiles>, conn: Executor = db): Promise<void> {
  await conn.insertInto('employer_profiles').values(values).execute();
}

export async function updateProfile(userId: string, values: Updateable<EmployerProfiles>, conn: Executor = db): Promise<void> {
  if (Object.values(values).every(v => v === undefined)) return;
  await conn.updateTable('employer_profiles').set(values).where('user_id', '=', userId).execute();
}

export async function setDocument(userId: string, column: EmployerDocumentColumn, stored: string, conn: Executor = db): Promise<void> {
  await conn
    .updateTable('employer_profiles')
    .set({ [column]: stored })
    .where('user_id', '=', userId)
    .execute();
}

/** A stored document reference (`cld:` ref or legacy URL) for the signed-URL endpoint. */
export async function findDocument(userId: string, column: EmployerDocumentColumn): Promise<string | null> {
  const row = await db.selectFrom('employer_profiles').select(column).where('user_id', '=', userId).executeTakeFirst();
  return row?.[column] ?? null;
}

/** The fields whose change voids an approval, locked so two concurrent edits cannot both slip past the check. */
export function lockVerificationState(userId: string, conn: Executor) {
  return conn
    .selectFrom('employer_profiles')
    .select(['verification_status', 'gst_number', 'pan_number'])
    .where('user_id', '=', userId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
}

/** Sends an approved employer back to the review queue. `verified_at` is kept (or set, for rows approved before it was recorded) so reviewers can tell a re-check from a first review. */
export async function markForReverification(userId: string, conn: Executor): Promise<void> {
  await conn.updateTable('employer_profiles').set({ verification_status: 'pending', rejection_code: null, rejection_reason: null, verified_at: sql`coalesce(verified_at, now())` }).where('user_id', '=', userId).execute();
  await conn.updateTable('users').set({ is_verified: false }).where('id', '=', userId).execute();
}
