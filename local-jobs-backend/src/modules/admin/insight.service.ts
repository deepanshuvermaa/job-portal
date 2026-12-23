import { DELETION_GRACE_DAYS } from '../account/constants';
import { AppError } from '../../platform/http/app-error';
import * as repo from './insight.repository';
import type { AuditQuery, SearchUsersQuery } from './schemas';

export async function searchUsers({ q, page, limit, include_deleted, role }: SearchUsersQuery) {
  const { rows, total } = await repo.searchUsers(q, { page, limit }, include_deleted, role);
  return { rows, page: { page, limit, total } };
}

/** Whether, and how, this account can sign in right now, so support can answer "why can't I log in" from one screen. */
export function signInStatus(account: { deleted_at: Date | null; deleted_by: string | null; anonymised_at: Date | null; banned_at: Date | null; is_active: boolean | null; deletion_requested_at: Date | null }, now = new Date()) {
  if (account.anonymised_at) return { state: 'erased' as const, restore_until: null };
  if (account.deleted_at) {
    if (account.deleted_by !== 'self') return { state: 'removed_by_admin' as const, restore_until: null };
    const until = new Date((account.deletion_requested_at ?? account.deleted_at).getTime() + DELETION_GRACE_DAYS * 86_400_000);
    // A ban made during the grace period is not undone by signing in, and neither is a lapsed grace period.
    if (account.banned_at || until.getTime() < now.getTime()) return { state: account.banned_at ? ('banned' as const) : ('removed_by_admin' as const), restore_until: null };
    return { state: 'grace' as const, restore_until: until.toISOString() };
  }
  if (account.is_active === false) return { state: 'banned' as const, restore_until: null };
  return { state: 'active' as const, restore_until: null };
}

/** One account on one screen: who they are, what they did, what they paid and what was done about them. */
export async function user360(userId: string) {
  const account = await repo.findAccount360(userId);
  if (!account) throw AppError.notFound('User not found');
  const isWorker = account.role === 'worker';
  const isEmployer = account.role === 'employer';
  const side = isWorker ? 'worker' : 'employer';
  const person = isWorker || isEmployer;
  const [profile, activity, payments, ledger, unlocks, reports, audit, interviews, invites, reviews, notes, verification_history] = await Promise.all([
    isWorker ? repo.workerProfile360(userId) : isEmployer ? repo.employerProfile360(userId) : null,
    isWorker ? repo.applicationsOf(userId) : isEmployer ? repo.jobsOf(userId) : [],
    isEmployer ? repo.paymentsOf(userId) : [],
    isEmployer ? repo.ledgerOf(userId) : [],
    repo.unlocksOf(userId),
    repo.reportsAbout(userId),
    repo.auditAbout(userId),
    person ? repo.interviewsOf(userId, side) : [],
    person ? repo.invitesOf(userId, side) : [],
    repo.reviewsOf(userId),
    repo.notesOf(userId),
    person ? repo.verificationHistory(userId) : [],
  ]);
  return {
    account: { ...account, sign_in: signInStatus(account) },
    profile: profile ?? null,
    activity_kind: isWorker ? 'applications' : 'jobs',
    activity,
    payments,
    ledger,
    unlocks,
    reports,
    audit,
    interviews,
    invites,
    reviews,
    notes,
    verification_history,
  };
}

export async function auditLog({ page, limit, ...filters }: AuditQuery) {
  const { rows, total } = await repo.listAudit(filters, { page, limit });
  return { rows, page: { page, limit, total } };
}
