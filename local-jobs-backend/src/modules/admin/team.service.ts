/**
 * The admin team (owner only): who has console access and with which role. Access is the `admin_roles` row; an
 * admin account without one can sign in but do nothing. Nobody changes their own role, so the owner calling this
 * always remains, and there is always at least one super_admin.
 */
import { firebaseUidForPhone } from '../../platform/auth/firebase';
import { clearUserStatusCache } from '../../platform/auth/user-status';
import { db, inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import * as authRepo from '../auth/repository';
import type { AdminRole } from './permissions';
import { audit } from './repository';
import type { AddTeamMemberInput } from './schemas';
import type { AdminContext } from './service';

export function listTeam() {
  return db
    .selectFrom('users as u')
    .leftJoin('admin_roles as r', 'r.user_id', 'u.id')
    .select(['u.id', 'u.phone', 'u.email', 'u.is_active', 'u.created_at', 'r.role', 'r.created_at as role_since'])
    .where('u.role', '=', 'admin')
    .where('u.deleted_at', 'is', null)
    .orderBy('u.created_at')
    .execute();
}

function assertNotSelf(ctx: AdminContext, userId: string): void {
  if (userId === ctx.adminId) throw AppError.forbidden('You cannot change your own access');
}

async function saveRole(ctx: AdminContext, userId: string, role: AdminRole, from: string | null): Promise<void> {
  await inTransaction(async trx => {
    await trx.insertInto('admin_roles').values({ user_id: userId, role }).onConflict(oc => oc.column('user_id').doUpdateSet({ role })).execute();
    await audit({ ...ctx, action: 'set_admin_role', targetType: 'user', targetId: userId, details: { from, to: role } }, trx);
  });
}

/** Gives console access to a number: an existing admin account, or a new one that signs in with an OTP. */
export async function addTeamMember(ctx: AdminContext, input: AddTeamMemberInput) {
  const existing = await authRepo.findByPhone(input.phone);
  if (existing && (existing.role !== 'admin' || existing.deleted_at)) {
    throw AppError.conflict('This number belongs to a worker or employer account. Use a different number for console access.');
  }
  if (existing) {
    assertNotSelf(ctx, existing.id);
    const current = await db.selectFrom('admin_roles').select('role').where('user_id', '=', existing.id).executeTakeFirst();
    await saveRole(ctx, existing.id, input.role, current?.role ?? null);
    return { id: existing.id, created: false };
  }
  const id = await firebaseUidForPhone(input.phone);
  await inTransaction(async trx => {
    await authRepo.insert({ id, phone: input.phone, role: 'admin' }, trx);
    await audit({ ...ctx, action: 'create_admin_account', targetType: 'user', targetId: id, details: { role: input.role } }, trx);
  });
  await saveRole(ctx, id, input.role, null);
  return { id, created: true };
}

async function teamMember(userId: string) {
  const row = await db
    .selectFrom('users as u')
    .leftJoin('admin_roles as r', 'r.user_id', 'u.id')
    .select(['u.id', 'r.role'])
    .where('u.id', '=', userId)
    .where('u.role', '=', 'admin')
    .where('u.deleted_at', 'is', null)
    .executeTakeFirst();
  if (!row) throw AppError.notFound('Admin not found');
  return row;
}

export async function changeTeamRole(ctx: AdminContext, userId: string, role: AdminRole) {
  assertNotSelf(ctx, userId);
  const member = await teamMember(userId);
  if (member.role !== role) await saveRole(ctx, userId, role, member.role);
  return { message: 'Role saved' };
}

/** Takes console access away at once: the role goes and every session ends. The account stays, for the audit trail. */
export async function removeTeamMember(ctx: AdminContext, userId: string) {
  assertNotSelf(ctx, userId);
  const member = await teamMember(userId);
  if (!member.role) return { message: 'No access to remove' };
  await inTransaction(async trx => {
    await trx.deleteFrom('admin_roles').where('user_id', '=', userId).execute();
    await authRepo.bumpTokenVersion(userId, trx);
    await audit({ ...ctx, action: 'remove_admin_role', targetType: 'user', targetId: userId, details: { from: member.role, to: null } }, trx);
  });
  clearUserStatusCache(userId);
  return { message: 'Access removed' };
}
