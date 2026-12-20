import { sql, type Insertable, type Updateable } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import type { WorkerProfiles } from '../../platform/db/database.types';

/** What a worker sees of their own profile. Documents come back as stored (`cld:` refs or URLs). */
const OWN_PROFILE_COLUMNS = [
  'id',
  'user_id',
  'full_name',
  'date_of_birth',
  'gender',
  'address',
  'city',
  'state',
  'pincode',
  'photo_url',
  'resume_url',
  'aadhaar_front_url',
  'aadhaar_back_url',
  'aadhaar_last4',
  'aadhaar_name',
  'ocr_verified',
  'skills',
  'experience_years',
  'experience_band',
  'shift',
  'languages',
  'locality',
  'voice_intro_url',
  'preferred_job_types',
  'preferred_locations',
  'bio',
  'contact_phone',
  'minimum_salary',
  'joining_days',
  'verification_status',
  'rejection_code',
  'rejection_reason',
  'verified_at',
  'average_rating',
  'total_ratings',
  'total_hires',
  'created_at',
  'updated_at',
] as const;

export type WorkerDocumentColumn = 'photo_url' | 'resume_url' | 'aadhaar_front_url' | 'aadhaar_back_url' | 'voice_intro_url';

export function findOwnProfile(userId: string) {
  return db
    .selectFrom('worker_profiles')
    .select(OWN_PROFILE_COLUMNS)
    .where('user_id', '=', userId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
}

export async function hasProfile(userId: string, conn: Executor = db): Promise<boolean> {
  const row = await conn.selectFrom('worker_profiles').select('id').where('user_id', '=', userId).executeTakeFirst();
  return Boolean(row);
}

export async function insertProfile(values: Insertable<WorkerProfiles>, conn: Executor = db): Promise<void> {
  await conn.insertInto('worker_profiles').values(values).execute();
}

export async function updateProfile(userId: string, values: Updateable<WorkerProfiles>, conn: Executor = db): Promise<void> {
  if (Object.values(values).every(v => v === undefined)) return;
  await conn.updateTable('worker_profiles').set(values).where('user_id', '=', userId).execute();
}

export async function setDocument(userId: string, column: WorkerDocumentColumn, stored: string | null, conn: Executor = db): Promise<void> {
  await conn
    .updateTable('worker_profiles')
    .set({ [column]: stored })
    .where('user_id', '=', userId)
    .execute();
}

export async function saveAadhaarScan(
  userId: string,
  scan: { last4: string; name: string | null; confidence: number },
): Promise<void> {
  await db
    .updateTable('worker_profiles')
    .set({
      aadhaar_last4: scan.last4,
      aadhaar_name: scan.name,
      ocr_confidence: scan.confidence,
      ocr_verified: scan.confidence > 80,
    })
    .where('user_id', '=', userId)
    .execute();
}

/** A stored document reference (`cld:` ref or legacy URL) for the signed-URL endpoint. */
export async function findDocument(userId: string, column: WorkerDocumentColumn): Promise<string | null> {
  const row = await db.selectFrom('worker_profiles').select(column).where('user_id', '=', userId).executeTakeFirst();
  return row?.[column] ?? null;
}

/**
 * If the worker is approved, sends them back to the ID check (#13), locking the row so a concurrent approval cannot
 * land in between. `verified_at` is kept (or set) so reviewers can tell a re-check from a first review, as for employers.
 * Returns whether it did.
 */
export async function requireReverificationIfApproved(userId: string, conn: Executor): Promise<boolean> {
  const current = await conn
    .selectFrom('worker_profiles')
    .select('verification_status')
    .where('user_id', '=', userId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (current?.verification_status !== 'approved') return false;
  await conn
    .updateTable('worker_profiles')
    .set({ verification_status: 'pending', rejection_code: null, rejection_reason: null, verified_at: sql`coalesce(verified_at, now())` })
    .where('user_id', '=', userId)
    .execute();
  await conn.updateTable('users').set({ is_verified: false }).where('id', '=', userId).execute();
  return true;
}
