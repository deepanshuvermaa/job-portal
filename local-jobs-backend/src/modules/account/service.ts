import { clearUserStatusCache } from '../../platform/auth/user-status';
import { inTransaction, type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { logger } from '../../platform/logger';
import { CURRENT_TERMS_VERSION, DELETION_GRACE_DAYS } from './constants';
import { cloudProviders, completeProviderErasure, type ErasureProviders } from './erasure';
import { collectUserData } from './export';
import { closeOpenApplications } from '../applications/service';
import * as repo from './repository';
import type { ConsentInput, LanguageInput } from './schemas';

const ERASURE_BATCH = 100;
const DAY_MS = 86_400_000;

export async function consentStatus(userId: string) {
  const row = await repo.findConsent(userId);
  if (!row) throw AppError.notFound('User not found');
  return {
    current_version: CURRENT_TERMS_VERSION,
    accepted_version: row.terms_version,
    accepted_at: row.terms_accepted_at,
    whatsapp_opt_in: row.whatsapp_opt_in,
    needs_reconsent: row.terms_version !== CURRENT_TERMS_VERSION,
  };
}

export async function acceptConsent(userId: string, input: ConsentInput) {
  await repo.setConsent(userId, { termsVersion: input.terms_version, whatsappOptIn: input.whatsapp_opt_in });
  return consentStatus(userId);
}

/** Messages follow the language the person uses the app in (CONTRACTS A20). */
export async function setLanguage(userId: string, input: LanguageInput) {
  await repo.setLanguage(userId, input.language);
  return { language: input.language };
}

export async function exportData(userId: string) {
  return { exported_at: new Date().toISOString(), ...(await collectUserData(userId)) };
}

/** Admin accounts are owned by the owner in SQL, so they cannot be erased through the app. */
export async function requestDeletion(userId: string, role: string) {
  if (role === 'admin') throw AppError.forbidden('Admin accounts are managed by the owner');
  await inTransaction(trx => repo.softDeleteAccount(userId, trx, 'self'));
  clearUserStatusCache(userId);
  return { message: 'Account deleted', erase_after_days: DELETION_GRACE_DAYS };
}

/**
 * Closes an employer's open jobs and tells the workers waiting on them (A-18). A self-deleted employer keeps
 * their jobs until the grace period ends, because signing in again brings the account back.
 */
export async function closeEmployerJobs(employerId: string, trx: Executor): Promise<void> {
  for (const job of await repo.openJobsOf(employerId, trx)) {
    await closeOpenApplications(trx, job.id, job.title, 'employer_removed');
    await repo.cancelJob(job.id, trx);
  }
}

/** An admin removal takes effect at once, so the employer's jobs close with it. */
export async function removeAccountByAdmin(userId: string, trx: Executor): Promise<void> {
  await closeEmployerJobs(userId, trx);
  await repo.softDeleteAccount(userId, trx, 'admin');
}

/**
 * Anonymises accounts whose grace period has passed, then finishes the steps that need a provider (files, login).
 * Anonymising commits first and never repeats; provider steps are recorded one by one, so a provider outage
 * only delays them to the next run. One failure must not stop the others, but it must still fail the job run
 * so the owner sees it in job_runs.
 */
export async function anonymiseDueAccounts(db: Executor, now: Date, providers: ErasureProviders = cloudProviders): Promise<number> {
  const due = await repo.dueForAnonymisation(db, new Date(now.getTime() - DELETION_GRACE_DAYS * DAY_MS), ERASURE_BATCH);
  let done = 0;
  let failed = 0;
  for (const { id } of due) {
    try {
      await db.transaction().execute(async trx => {
        await closeEmployerJobs(id, trx);
        await repo.anonymise(id, trx, now);
      });
      done += 1;
    } catch (err) {
      failed += 1;
      logger.error({ err, userId: id }, 'could not anonymise account');
    }
  }
  const provider = await completeProviderErasure(db, providers, now);
  if (failed > 0) throw new Error(`${failed} of ${due.length} accounts could not be anonymised`);
  if (provider.failed > 0) throw new Error(`${provider.failed} account erasure steps failed at a provider and will be retried`);
  return done;
}
