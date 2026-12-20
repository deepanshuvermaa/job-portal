/**
 * Account status for authentication, cached for about a minute so a ban takes effect quickly
 * without a database round trip on every request. Authentication is the only caller.
 */
import { LIMITS, type Role } from '../../domain/constants';
import { db } from '../db/db';

export interface UserStatus {
  id: string;
  role: Role;
  isActive: boolean;
  isDeleted: boolean;
  tokenVersion: number;
}

const cache = new Map<string, { value: UserStatus | null; expiresAt: number }>();

export async function getUserStatus(userId: string): Promise<UserStatus | null> {
  const hit = cache.get(userId);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const row = await db
    .selectFrom('users')
    .select(['id', 'role', 'is_active', 'deleted_at', 'token_version'])
    .where('id', '=', userId)
    .executeTakeFirst();
  const value: UserStatus | null = row
    ? { id: row.id, role: row.role as Role, isActive: row.is_active !== false, isDeleted: row.deleted_at !== null, tokenVersion: row.token_version }
    : null;
  cache.set(userId, { value, expiresAt: Date.now() + LIMITS.USER_STATUS_CACHE_MS });
  return value;
}

/** Drops cached status for one user (after a ban, unban or delete) or for everyone. */
export function clearUserStatusCache(userId?: string): void {
  if (userId) cache.delete(userId);
  else cache.clear();
}
