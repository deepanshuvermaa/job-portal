import type { Role } from '../../domain/constants';
import { verifyPhoneIdToken, type VerifiedPhone } from '../../platform/auth/firebase';
import { hashPassword, spendPasswordCheck, verifyPassword } from '../../platform/auth/password';
import { issueTokens, verifyRefreshToken, type SignInMethod, type TokenPair } from '../../platform/auth/tokens';
import { clearUserStatusCache, getUserStatus } from '../../platform/auth/user-status';
import { inTransaction, type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import * as accountRepo from '../account/repository';
import * as employersRepo from '../employers/repository';
import * as workersRepo from '../workers/repository';
import * as repo from './repository';
import type { PasswordLoginBody, RegisterEmployerBody, RegisterWorkerBody, SetPasswordBody, VerifyBody } from './schemas';

type StoredUser = NonNullable<Awaited<ReturnType<typeof repo.findByPhone>>>;
type UserDto = Omit<StoredUser, 'deleted_at' | 'deleted_by' | 'anonymised_at' | 'banned_at' | 'token_version'>;

const suspended = () => new AppError('ACCOUNT_SUSPENDED', 403, 'This account is suspended');
const removed = () => new AppError('ACCOUNT_DELETED', 403, 'This account was removed');

/**
 * Who may sign in. A person's own deletion can be undone during the grace period (W-03); an admin removal
 * or a finished erasure cannot, and a ban is a different message (A-16).
 */
function standing(user: StoredUser): 'active' | 'restorable' {
  if (user.deleted_at) {
    // A ban made during the grace period must not be undone by signing in.
    if (user.deleted_by === 'self' && !user.anonymised_at) {
      if (user.banned_at) throw suspended();
      return 'restorable';
    }
    throw removed();
  }
  if (user.is_active === false) throw suspended();
  return 'active';
}

/** Brings a self-deleted account back and returns it as it is now. */
async function restore(user: StoredUser, trx: Executor): Promise<UserDto> {
  await accountRepo.restoreAccount(user.id, user.deleted_at as Date, trx);
  clearUserStatusCache(user.id);
  return repo.findActiveById(user.id, trx).then(found => found as UserDto);
}

function toDto(user: StoredUser): UserDto {
  const { deleted_at: _deleted, deleted_by: _by, anonymised_at: _anonymised, banned_at: _banned, token_version: _tv, ...dto } = user;
  return dto;
}

export type VerifyResult =
  | { isNewUser: true; phone: string }
  | { user: UserDto; tokens: TokenPair; isNewUser: boolean; accountRestored: boolean };

/** Exchanges a Firebase phone token for app tokens. Roles come from the DB for existing users. */
export async function verify(input: VerifyBody): Promise<VerifyResult> {
  const identity = await verifyPhoneIdToken(input.firebaseToken);
  const existing = await repo.findByPhone(identity.phone);
  if (existing) {
    const restorable = standing(existing) === 'restorable';
    const user = restorable ? await inTransaction(trx => restore(existing, trx)) : toDto(existing);
    return { user, tokens: issueTokens(user.id, user.role as Role, existing.token_version, 'otp'), isNewUser: false, accountRestored: restorable };
  }
  const role = input.role;
  if (!role) return { isNewUser: true, phone: identity.phone };
  const user = await inTransaction(async trx => {
    const created = await repo.insert({ id: identity.uid, phone: identity.phone, role }, trx);
    if (role === 'worker') await workersRepo.insertProfile({ user_id: created.id, full_name: '' }, trx);
    return created;
  });
  return { user, tokens: issueTokens(user.id, role, 0, 'otp'), isNewUser: true, accountRestored: false };
}

/** Finds or creates the user for this phone; an existing account must already have `role`. */
async function userForRegistration(
  identity: VerifiedPhone,
  role: Role,
  trx: Executor,
): Promise<{ user: UserDto; restored: boolean; tokenVersion: number }> {
  const existing = await repo.findByPhone(identity.phone, trx);
  if (!existing) return { user: await repo.insert({ id: identity.uid, phone: identity.phone, role }, trx), restored: false, tokenVersion: 0 };
  const restorable = standing(existing) === 'restorable';
  if (existing.role !== role) throw AppError.conflict('This phone number is already registered with a different account type');
  return { user: restorable ? await restore(existing, trx) : toDto(existing), restored: restorable, tokenVersion: existing.token_version };
}

export interface Registration {
  result: { user: UserDto; tokens: TokenPair; accountRestored: boolean };
  created: boolean;
}

export async function registerWorker(input: RegisterWorkerBody): Promise<Registration> {
  const identity = await verifyPhoneIdToken(input.firebaseToken);
  const { firebaseToken: _token, terms_accepted: _accepted, terms_version, whatsapp_opt_in, ...profile } = input;
  return inTransaction(async trx => {
    const { user: found, restored, tokenVersion } = await userForRegistration(identity, 'worker', trx);
    const user = await repo.recordConsent(found.id, { termsVersion: terms_version, whatsappOptIn: whatsapp_opt_in }, trx);
    const exists = await workersRepo.hasProfile(user.id, trx);
    if (exists) await workersRepo.updateProfile(user.id, profile, trx);
    else await workersRepo.insertProfile({ ...profile, user_id: user.id, verification_status: 'pending' }, trx);
    return { result: { user, tokens: issueTokens(user.id, 'worker', tokenVersion, 'otp'), accountRestored: restored }, created: !exists };
  });
}

export async function registerEmployer(input: RegisterEmployerBody): Promise<Registration> {
  const identity = await verifyPhoneIdToken(input.firebaseToken);
  const { firebaseToken: _token, terms_accepted: _accepted, terms_version, whatsapp_opt_in, ...profile } = input;
  return inTransaction(async trx => {
    const { user: found, restored, tokenVersion } = await userForRegistration(identity, 'employer', trx);
    const user = await repo.recordConsent(found.id, { termsVersion: terms_version, whatsappOptIn: whatsapp_opt_in }, trx);
    // A completed business profile is never overwritten by a repeated signup.
    const exists = await employersRepo.hasProfile(user.id, trx);
    if (!exists) await employersRepo.insertProfile({ ...profile, user_id: user.id, verification_status: 'pending' }, trx);
    return { result: { user, tokens: issueTokens(user.id, 'employer', tokenVersion, 'otp'), accountRestored: restored }, created: !exists };
  });
}

/**
 * Rotates tokens. The account is re-read from the DB so a ban takes effect at the next refresh, and a token
 * from before a logout, deletion or ban (an older token_version) is refused (#15).
 */
export async function refresh(refreshToken: string): Promise<TokenPair> {
  const claims = verifyRefreshToken(refreshToken);
  clearUserStatusCache(claims.userId);
  const status = await getUserStatus(claims.userId);
  if (!status || status.isDeleted) throw AppError.unauthorized();
  if (!status.isActive) throw new AppError('ACCOUNT_SUSPENDED', 401, 'This account is suspended');
  if (claims.tv !== status.tokenVersion) throw AppError.unauthorized('Your session has ended. Please log in again.');
  return issueTokens(status.id, status.role, status.tokenVersion, claims.via);
}

/** Signs this user out everywhere: every refresh token issued so far stops working (#15). */
export async function logout(userId: string): Promise<void> {
  await repo.bumpTokenVersion(userId);
  clearUserStatusCache(userId);
}

// ---- Password sign-in: a second way in beside OTP, for people an admin set up or who cannot wait for a code ----

/** Five wrong passwords in a row lock password sign-in for 15 minutes; OTP still works meanwhile. */
const PASSWORD_LOCK_AFTER = 5;
const PASSWORD_LOCK_MINUTES = 15;
/** A password an admin set stops working if its owner has not replaced it within this many days. */
export const TEMPORARY_PASSWORD_DAYS = 7;
const DAY_MS = 86_400_000;

type SavedPassword = NonNullable<Awaited<ReturnType<typeof repo.findPassword>>>;

/** Checks a password, counting a miss towards the lock. `wrong` is the error to answer a miss with. */
async function checkPassword(userId: string, saved: SavedPassword, password: string, wrong: () => AppError): Promise<void> {
  if (saved.locked_until && saved.locked_until > new Date()) {
    throw new AppError('PASSWORD_LOCKED', 429, `Too many wrong passwords. Try again in ${PASSWORD_LOCK_MINUTES} minutes, or sign in with an OTP.`);
  }
  if (await verifyPassword(password, saved.hash)) return;
  await repo.recordPasswordFailure(userId, PASSWORD_LOCK_AFTER, PASSWORD_LOCK_MINUTES);
  throw wrong();
}

/** The one rule a length check misses: the phone number is the first thing anyone would try. */
export function assertUsablePassword(password: string, phone: string): void {
  if (password.includes(phone)) throw AppError.validation('Do not use your mobile number in your password');
}

/** Same answer for an unknown number, a number without a password and a wrong password, so none can be told apart. */
const wrongLogin = () => new AppError('WRONG_PASSWORD', 401, 'Wrong mobile number or password');

/** Admin accounts are left out on purpose: the console signs in with an OTP only. */
export async function passwordLogin(input: PasswordLoginBody) {
  const user = await repo.findByPhone(input.phone);
  const saved = user && user.role !== 'admin' ? await repo.findPassword(user.id) : undefined;
  if (!user || !saved) {
    await spendPasswordCheck(input.password);
    throw wrongLogin();
  }
  await checkPassword(user.id, saved, input.password, wrongLogin);
  if (saved.temporary && saved.set_at.getTime() < Date.now() - TEMPORARY_PASSWORD_DAYS * DAY_MS) {
    throw new AppError('PASSWORD_EXPIRED', 401, 'This temporary password has expired. Sign in with an OTP, or ask LocalJobs for a new one.');
  }
  const restorable = standing(user) === 'restorable';
  const signedIn = restorable ? await inTransaction(trx => restore(user, trx)) : toDto(user);
  await repo.clearPasswordFailures(user.id);
  return {
    user: signedIn,
    tokens: issueTokens(signedIn.id, signedIn.role as Role, user.token_version, 'password'),
    isNewUser: false,
    accountRestored: restorable,
    // A password someone else set: the app asks for a new one before anything else.
    mustChangePassword: saved.temporary,
  };
}

/**
 * Sets or changes the signed-in person's own password. The current one is asked for unless this session began with an
 * OTP, which already proves the phone (how a forgotten password is replaced). Every other session ends; this device
 * gets fresh tokens.
 */
export async function setOwnPassword(userId: string, input: SetPasswordBody, via?: SignInMethod): Promise<TokenPair> {
  const user = await repo.findActiveById(userId);
  if (!user) throw AppError.notFound('User not found');
  if (user.role === 'admin') throw AppError.forbidden('Admin accounts sign in with an OTP only');
  const saved = await repo.findPassword(userId);
  // 400, not 401: the session is fine, and a 401 would sign the person out.
  if (saved && via !== 'otp') await checkPassword(userId, saved, input.current_password ?? '', () => new AppError('WRONG_PASSWORD', 400, 'Your current password is wrong'));
  assertUsablePassword(input.new_password, user.phone);
  const hash = await hashPassword(input.new_password);
  const version = await inTransaction(async trx => {
    await repo.savePassword(userId, { hash, temporary: false, setBy: userId }, trx);
    return repo.bumpTokenVersion(userId, trx);
  });
  clearUserStatusCache(userId);
  return issueTokens(userId, user.role as Role, version, via);
}

/** The caller, plus whether they have a password and whether a change must quote it (not after an OTP sign-in; see setOwnPassword). */
export async function me(userId: string, via?: SignInMethod): Promise<UserDto & { has_password: boolean; needs_current_password: boolean }> {
  const user = await repo.findActiveById(userId);
  if (!user) throw AppError.notFound('User not found');
  const hasPassword = Boolean(await repo.findPassword(userId));
  return { ...user, has_password: hasPassword, needs_current_password: hasPassword && via !== 'otp' };
}
