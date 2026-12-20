import { sql } from 'kysely';
import type { Role } from '../../domain/constants';
import { db, type Executor } from '../../platform/db/db';

/** The user DTO returned by login, registration and /me. */
const USER_COLUMNS = [
  'id',
  'phone',
  'email',
  'role',
  'is_verified',
  'is_active',
  'language',
  'whatsapp_opt_in',
  'created_at',
  'updated_at',
] as const;

export function findByPhone(phone: string, conn: Executor = db) {
  return conn.selectFrom('users').select([...USER_COLUMNS, 'deleted_at', 'deleted_by', 'anonymised_at', 'banned_at', 'token_version']).where('phone', '=', phone).executeTakeFirst();
}

export function findActiveById(userId: string, conn: Executor = db) {
  return conn.selectFrom('users').select(USER_COLUMNS).where('id', '=', userId).where('deleted_at', 'is', null).executeTakeFirst();
}

export function insert(user: { id: string; phone: string; role: Role }, conn: Executor = db) {
  return conn.insertInto('users').values(user).returning(USER_COLUMNS).executeTakeFirstOrThrow();
}

export function recordConsent(userId: string, consent: { termsVersion: string; whatsappOptIn: boolean }, conn: Executor) {
  return conn
    .updateTable('users')
    .set({
      terms_accepted_at: sql`now()`,
      terms_version: consent.termsVersion,
      whatsapp_opt_in: consent.whatsappOptIn,
      whatsapp_opt_in_at: consent.whatsappOptIn ? sql`now()` : null,
    })
    .where('id', '=', userId)
    .returning(USER_COLUMNS)
    .executeTakeFirstOrThrow();
}

/** Roles of active, non-deleted users, for checks that a counterpart exists. */
export function findActiveRoles(userIds: string[]) {
  return db
    .selectFrom('users')
    .select(['id', 'role'])
    .where('id', 'in', userIds)
    .where('deleted_at', 'is', null)
    .where('is_active', 'is not', false)
    .execute();
}

/** Ends every session of this user at their next refresh (#15). Deletion and bans bump it in the database. */
export async function bumpTokenVersion(userId: string, conn: Executor = db): Promise<void> {
  await conn.updateTable('users').set(eb => ({ token_version: eb('token_version', '+', 1) })).where('id', '=', userId).execute();
}
