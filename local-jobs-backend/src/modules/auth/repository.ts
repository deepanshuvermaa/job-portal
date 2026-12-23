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

export function insert(user: { id: string; phone: string; role: Role; email?: string | null }, conn: Executor = db) {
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

/** Ends every session of this user at their next refresh (#15). Deletion and bans bump it in the database. Returns the new version. */
export async function bumpTokenVersion(userId: string, conn: Executor = db): Promise<number> {
  const row = await conn
    .updateTable('users')
    .set(eb => ({ token_version: eb('token_version', '+', 1) }))
    .where('id', '=', userId)
    .returning('token_version')
    .executeTakeFirst();
  return row?.token_version ?? 0;
}

export function findPassword(userId: string, conn: Executor = db) {
  return conn.selectFrom('user_passwords').select(['hash', 'temporary', 'set_at', 'locked_until']).where('user_id', '=', userId).executeTakeFirst();
}

/** Sets or replaces the password, and lifts any lock. */
export async function savePassword(userId: string, values: { hash: string; temporary: boolean; setBy: string }, conn: Executor = db): Promise<void> {
  const row = { hash: values.hash, temporary: values.temporary, set_by: values.setBy, set_at: sql<Date>`now()`, failures: 0, locked_until: null };
  await conn
    .insertInto('user_passwords')
    .values({ user_id: userId, ...row })
    .onConflict(oc => oc.column('user_id').doUpdateSet(row))
    .execute();
}

/** Counts a wrong password; the `limit`-th in a row locks password sign-in for `lockMinutes`, and so does each one after it. */
export async function recordPasswordFailure(userId: string, limit: number, lockMinutes: number): Promise<void> {
  await db
    .updateTable('user_passwords')
    .set(eb => ({
      failures: eb('failures', '+', 1),
      locked_until: sql<Date | null>`case when failures + 1 >= ${limit} then now() + make_interval(mins => ${lockMinutes}) else locked_until end`,
    }))
    .where('user_id', '=', userId)
    .execute();
}

export async function clearPasswordFailures(userId: string): Promise<void> {
  await db.updateTable('user_passwords').set({ failures: 0, locked_until: null }).where('user_id', '=', userId).where('failures', '>', 0).execute();
}
