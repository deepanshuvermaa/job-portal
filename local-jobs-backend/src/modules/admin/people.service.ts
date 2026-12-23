/**
 * Admin actions on one person from User 360 (CONTRACTS A30): restore, verification reset, media removal, posting pause,
 * contact revoke and notes. Each one runs in a single transaction that changes the data, writes the audit row (reason,
 * from, to) and queues the notice. A repeat of the current state changes nothing, writes no audit row and tells no one.
 */
import { DELETION_GRACE_DAYS } from '../account/constants';
import * as authRepo from '../auth/repository';
import { assertUsablePassword, TEMPORARY_PASSWORD_DAYS } from '../auth/service';
import { hashPassword } from '../../platform/auth/password';
import * as accountRepo from '../account/repository';
import { clearUserStatusCache } from '../../platform/auth/user-status';
import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { enqueueNotification } from '../../platform/notify/enqueue';
import * as repo from './people.repository';
import { MEDIA_COLUMNS } from './people.repository';
import type { MediaKind, NoteInput, OptionalReasonInput, ReasonInput, RevokeUnlockInput } from './people.schemas';
import { audit, findAccount } from './repository';
import type { TemporaryPasswordInput } from './schemas';
import type { AdminContext } from './service';

const DAY_MS = 86_400_000;

async function activeAccount(userId: string, roles: readonly string[]) {
  const account = await findAccount(userId);
  if (!account || account.deleted_at || !roles.includes(account.role)) throw AppError.notFound('User not found');
  return account;
}

/** Puts back an account its owner deleted, while the 30-day grace period has not ended. An admin removal is final. */
export async function restoreAccount(ctx: AdminContext, userId: string, input: OptionalReasonInput) {
  await inTransaction(async trx => {
    const account = await trx
      .selectFrom('users')
      .select(['id', 'role', 'deleted_at', 'deleted_by', 'deletion_requested_at', 'anonymised_at', 'banned_at'])
      .where('id', '=', userId)
      .forUpdate()
      .executeTakeFirst();
    if (!account || !account.deleted_at) throw AppError.notFound('This account is not deleted');
    if (account.role === 'admin') throw AppError.forbidden('Admin accounts are managed by the owner');
    if (account.deleted_by !== 'self' || account.anonymised_at) {
      throw AppError.conflict('Only an account its owner deleted can be restored. One an admin removed, or one already erased, cannot.');
    }
    const since = account.deletion_requested_at ?? account.deleted_at;
    if (Date.now() > since.getTime() + DELETION_GRACE_DAYS * DAY_MS) {
      throw AppError.conflict('The 30 days to restore this account are over. Its data is about to be erased.');
    }
    await accountRepo.restoreAccount(userId, account.deleted_at, trx);
    await audit(
      { ...ctx, action: 'restore_user', targetType: 'user', targetId: userId, details: { from: 'deleted', to: account.banned_at ? 'banned' : 'active', reason: input.reason ?? null } },
      trx,
    );
  });
  clearUserStatusCache(userId);
  return { message: 'Account restored' };
}

/** Sends a profile back to the queue so the person must send their documents again. */
export async function resetVerification(ctx: AdminContext, userId: string, input: ReasonInput) {
  const account = await activeAccount(userId, ['worker', 'employer']);
  const table = account.role === 'worker' ? 'worker_profiles' : 'employer_profiles';
  const changed = await inTransaction(async trx => {
    const result = await repo.resetVerification(table, userId, trx);
    if (!result) throw AppError.notFound('Profile not found');
    if (result.from === 'pending') return false;
    await audit(
      { ...ctx, action: 'reset_verification', targetType: 'user', targetId: userId, details: { from: result.from, to: 'pending', reason_code: input.reason_code ?? null, reason: input.note ?? null } },
      trx,
    );
    await enqueueNotification(trx, { userId, template: 'verification_reset', params: { reason: input.note ?? null, reasonCode: input.reason_code ?? null } });
    return true;
  });
  return { message: changed ? 'Sent back for a new check' : 'Already waiting for a check' };
}

const MEDIA_GROUP = { photo: 'photo', logo: 'photo', voice_intro: 'voice' } as const;

/** Unlinks one photo, document or voice intro. Verification is not touched: reset it separately if the document mattered. */
export async function removeMedia(ctx: AdminContext, userId: string, kind: MediaKind, input: ReasonInput) {
  const account = await activeAccount(userId, ['worker', 'employer']);
  const role = account.role as 'worker' | 'employer';
  const columns = MEDIA_COLUMNS[role][kind];
  if (!columns) throw AppError.validation(`A ${role} profile has no ${kind.replace(/_/g, ' ')}`);
  const removed = await inTransaction(async trx => {
    if (!(await repo.clearMedia(role, userId, columns, trx))) return false;
    await audit(
      { ...ctx, action: 'remove_media', targetType: 'user', targetId: userId, details: { kind, from: 'present', to: 'removed', reason_code: input.reason_code ?? null, reason: input.note ?? null } },
      trx,
    );
    await enqueueNotification(trx, {
      userId,
      template: 'media_removed',
      params: { kind: MEDIA_GROUP[kind as keyof typeof MEDIA_GROUP] ?? 'document', reason: input.note ?? null, reasonCode: input.reason_code ?? null },
    });
    return true;
  });
  return { message: removed ? 'Removed' : 'Nothing to remove' };
}

/** Pauses or resumes an employer's posting without touching the account: their jobs hide and creating one is refused. */
export async function setPostingSuspended(ctx: AdminContext, userId: string, suspended: boolean, input: Partial<ReasonInput> & OptionalReasonInput) {
  await activeAccount(userId, ['employer']);
  const changed = await inTransaction(async trx => {
    const result = await repo.setPostingSuspended(userId, suspended, trx);
    if (result === null) throw AppError.notFound('Employer profile not found');
    if (!result) return false;
    await audit(
      {
        ...ctx,
        action: suspended ? 'suspend_posting' : 'restore_posting',
        targetType: 'user',
        targetId: userId,
        details: { from: suspended ? 'allowed' : 'suspended', to: suspended ? 'suspended' : 'allowed', reason_code: input.reason_code ?? null, reason: input.note ?? input.reason ?? null },
      },
      trx,
    );
    await enqueueNotification(
      trx,
      suspended
        ? { userId, template: 'posting_suspended', params: { reason: input.note ?? null, reasonCode: input.reason_code ?? null } }
        : { userId, template: 'posting_restored', params: {} },
    );
    return true;
  });
  const done = suspended ? 'Posting paused' : 'Posting allowed again';
  return { message: changed ? done : suspended ? 'Posting was already paused' : 'Posting was already allowed' };
}

/**
 * Takes a worker's contact away from the employer for good (the pair cannot be unlocked again until reinstated).
 * A paid unlock is returned to the employer only when `refund_credit` is set, through the ledger as `admin_refund`.
 */
export async function revokeUnlock(ctx: AdminContext, userId: string, unlockId: string, input: RevokeUnlockInput) {
  const result = await inTransaction(async trx => {
    const found = await repo.lockUnlock(unlockId, trx);
    if (!found || (found.employer_id !== userId && found.worker_id !== userId)) throw AppError.notFound('Contact unlock not found');
    await repo.lockEmployerUnlocks(found.employer_id, trx);
    const unlock = (await repo.lockUnlock(unlockId, trx)) ?? found;
    const revoke = unlock.revoked_at === null;
    let refund = false;
    if (input.refund_credit) {
      if (!unlock.paid || unlock.credits_spent <= 0) throw AppError.conflict('This contact was free, so there is no credit to return.');
      const blocker = await repo.refundBlocker(unlock, trx);
      if (blocker === 'not_spent') throw AppError.conflict('No credit was spent on this contact, so there is nothing to return.');
      refund = blocker === null;
      if (blocker === 'already_refunded' && !revoke) throw AppError.conflict('The credit for this contact was already returned.');
    }
    if (!revoke && !refund) return { revoked: false, refunded: false };
    if (revoke) await repo.setUnlockRevoked(unlockId, ctx.adminId, trx);
    if (refund) await repo.refundCredit(unlock.employer_id, unlockId, trx);
    await audit(
      {
        ...ctx,
        action: revoke ? 'revoke_unlock' : 'refund_unlock',
        targetType: 'user',
        targetId: unlock.employer_id,
        details: {
          from: revoke ? 'unlocked' : 'revoked',
          to: 'revoked',
          worker_id: unlock.worker_id,
          reason_code: input.reason_code ?? null,
          reason: input.note ?? null,
          refunded_credits: refund ? 1 : 0,
        },
      },
      trx,
    );
    await enqueueNotification(trx, {
      userId: unlock.employer_id,
      template: 'contact_revoked',
      params: { workerName: await repo.nameOf(unlock.worker_id, trx), refunded: refund },
      dedupeKey: `${unlockId}:${refund ? 'refund' : 'revoke'}`,
    });
    return { revoked: revoke, refunded: refund };
  });
  const message = !result.revoked && !result.refunded ? 'Already revoked' : result.refunded ? 'Contact revoked and credit returned' : 'Contact revoked';
  return { message };
}

/** Undoes a revoke. Not after a refund: the employer would then hold the contact and the credit. */
export async function reinstateUnlock(ctx: AdminContext, userId: string, unlockId: string, input: OptionalReasonInput) {
  await inTransaction(async trx => {
    const found = await repo.lockUnlock(unlockId, trx);
    if (!found || (found.employer_id !== userId && found.worker_id !== userId)) throw AppError.notFound('Contact unlock not found');
    if (found.revoked_at === null) return;
    if (await repo.hasAdminRefund(unlockId, trx)) throw AppError.conflict('The credit was already returned, so this contact cannot be given back.');
    await repo.setUnlockRevoked(unlockId, null, trx);
    await audit(
      { ...ctx, action: 'reinstate_unlock', targetType: 'user', targetId: found.employer_id, details: { from: 'revoked', to: 'unlocked', worker_id: found.worker_id, reason: input.reason ?? null } },
      trx,
    );
  });
  return { message: 'Contact given back' };
}

/** A note only admins read. It is audited with its text, so who wrote what stays on record. */
export async function addNote(ctx: AdminContext, userId: string, input: NoteInput) {
  const account = await findAccount(userId);
  if (!account || account.anonymised_at) throw AppError.notFound('User not found');
  const note = await inTransaction(async trx => {
    const saved = await repo.insertNote(userId, ctx.adminId, input.note, trx);
    await audit({ ...ctx, action: 'add_user_note', targetType: 'user', targetId: userId, details: { note: input.note } }, trx);
    return saved;
  });
  return { message: 'Note saved', data: note };
}

/**
 * Gives a worker or employer a temporary password, for example over a call when they cannot get an OTP. It ends
 * their sessions; they must pick their own password at the next sign-in, and it stops working after a few days.
 * The password is never written to the audit log.
 */
export async function setTemporaryPassword(ctx: AdminContext, userId: string, input: TemporaryPasswordInput) {
  const account = await activeAccount(userId, ['worker', 'employer']);
  assertUsablePassword(input.password, account.phone);
  const hash = await hashPassword(input.password);
  await inTransaction(async trx => {
    await authRepo.savePassword(userId, { hash, temporary: true, setBy: ctx.adminId }, trx);
    await authRepo.bumpTokenVersion(userId, trx);
    await audit({ ...ctx, action: 'set_temporary_password', targetType: 'user', targetId: userId, details: { reason: input.reason ?? null } }, trx);
  });
  clearUserStatusCache(userId);
  return { message: 'Temporary password set', expires_in_days: TEMPORARY_PASSWORD_DAYS };
}

/** Ends every session on every device at the next refresh, for a lost phone or a shared login. */
export async function signOutEverywhere(ctx: AdminContext, userId: string, input: OptionalReasonInput) {
  await activeAccount(userId, ['worker', 'employer']);
  await inTransaction(async trx => {
    await authRepo.bumpTokenVersion(userId, trx);
    await audit({ ...ctx, action: 'sign_out_everywhere', targetType: 'user', targetId: userId, details: { reason: input.reason ?? null } }, trx);
  });
  clearUserStatusCache(userId);
  return { message: 'Signed out on every device' };
}
