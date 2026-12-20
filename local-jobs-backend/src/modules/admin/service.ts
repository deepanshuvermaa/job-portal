/**
 * Admin: single-profile verification, dashboard and account moderation. Every change is audited with the
 * acting admin's real user id.
 */
import { clearUserStatusCache } from '../../platform/auth/user-status';
import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { enqueueNotification } from '../../platform/notify/enqueue';
import { removeAccountByAdmin } from '../account/service';
import { findAdminRole, ROLE_PERMISSIONS } from './permissions';
import * as repo from './repository';
import type { BanUserInput, DeleteUserInput, VerifyProfileInput } from './schemas';

export interface AdminContext {
  adminId: string;
  ip?: string;
  userAgent?: string;
}

export async function verifyProfile(ctx: AdminContext, kind: 'worker' | 'employer', userId: string, input: VerifyProfileInput) {
  const table = kind === 'worker' ? 'worker_profiles' : 'employer_profiles';
  const approve = input.status === 'approved';
  const code = approve ? null : (input.reason_code ?? null);
  const note = approve ? null : (input.rejection_reason ?? null);
  const changed = await inTransaction(async trx => {
    const result = await repo.setVerification(table, userId, { status: input.status, code, note, adminId: ctx.adminId }, trx);
    if (!result) return false;
    await repo.audit(
      { ...ctx, action: `verify_${kind}`, targetType: 'user', targetId: userId, details: { from: result.from, to: input.status, reason_code: code, reason: note } },
      trx,
    );
    await enqueueNotification(
      trx,
      approve ? { userId, template: 'account_verified', params: {} } : { userId, template: 'account_rejected', params: { reason: note, reasonCode: code } },
    );
    return true;
  });
  if (!changed) throw AppError.notFound('Profile not found');
  return { message: `${kind === 'worker' ? 'Worker' : 'Employer'} ${input.status}` };
}

export const dashboard = () => repo.dashboardCounts();

/** What the console should offer this admin; the server still enforces every permission on its own. */
export async function adminProfile(userId: string) {
  const role = await findAdminRole(userId);
  return { role, permissions: role ? ROLE_PERMISSIONS[role] : [] };
}

async function assertManageable(ctx: AdminContext, userId: string): Promise<void> {
  if (userId === ctx.adminId) throw AppError.forbidden('You cannot change your own account here');
  const account = await repo.findAccount(userId);
  // An account its owner deleted is still the admin's to ban or remove until it is anonymised (RV-04).
  const inGrace = account?.deleted_by === 'self' && !account.anonymised_at;
  if (!account || (account.deleted_at && !inGrace)) throw AppError.notFound('User not found');
  if (account.role === 'admin') throw AppError.forbidden('Admin accounts are managed by the owner');
}

/** Takes effect within the account-status cache window (about a minute) on every instance. */
export async function setBanned(ctx: AdminContext, userId: string, banned: boolean, input: BanUserInput = {}) {
  await assertManageable(ctx, userId);
  // One transaction with its audit row (m3): a ban that cannot be recorded does not happen.
  await inTransaction(async trx => {
    await repo.setBanned(userId, banned, trx);
    await repo.audit(
      {
        ...ctx,
        action: banned ? 'ban_user' : 'unban_user',
        targetType: 'user',
        targetId: userId,
        details: { from: banned ? 'active' : 'banned', to: banned ? 'banned' : 'active', reason: input.reason ?? null },
      },
      trx,
    );
  });
  clearUserStatusCache(userId);
  return { message: banned ? 'User banned' : 'User unbanned' };
}

/** Soft delete (CONTRACTS §6 A12): financial rows are kept; erasure is a later DPDP workflow. */
export async function deleteUser(ctx: AdminContext, userId: string, input: DeleteUserInput) {
  if (input.confirm !== userId) throw AppError.validation('Confirm by sending the user id as "confirm"');
  await assertManageable(ctx, userId);
  await inTransaction(async trx => {
    await removeAccountByAdmin(userId, trx);
    await repo.audit(
      { ...ctx, action: 'delete_user', targetType: 'user', targetId: userId, details: { from: 'active', to: 'deleted', reason: input.reason ?? null } },
      trx,
    );
  });
  clearUserStatusCache(userId);
  return { message: 'User deleted' };
}
