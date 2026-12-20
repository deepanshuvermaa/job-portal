/**
 * The part of account erasure that happens outside the database: the person's files in Cloudinary and
 * their Firebase Auth user (so the same phone can sign up fresh). It runs after the anonymising
 * transaction has committed and is safe to repeat: each finished step is recorded on the user row,
 * a failed one is retried by the next run, and nothing here touches an already anonymised row's data.
 */
import type { Executor } from '../../platform/db/db';
import { logger } from '../../platform/logger';
import { deleteFirebaseUser } from '../../platform/auth/firebase';
import { deleteFolderAssets } from '../../platform/storage/cloudinary';
import * as repo from './repository';

const PROVIDER_BATCH = 100;

type Outcome = 'deleted' | 'unconfigured';

/** Injected so tests (and local development) never call a real provider. */
export interface ErasureProviders {
  deleteAssets(userId: string): Promise<Outcome>;
  deleteAuthUser(userId: string): Promise<Outcome>;
}

/**
 * Uploads go to `workers/<id>` or `employers/<id>` (see the uploadDocument functions). Invoice PDFs
 * under `invoices/` are tax records the law makes us keep, so they are not touched.
 */
const userFolders = (userId: string) => [`workers/${userId}`, `employers/${userId}`];

export const cloudProviders: ErasureProviders = {
  async deleteAssets(userId) {
    const outcomes = await Promise.all(userFolders(userId).map(deleteFolderAssets));
    return outcomes.includes('unconfigured') ? 'unconfigured' : 'deleted';
  },
  // A Firebase uid is the user's id (modules/auth creates users with the uid as primary key).
  deleteAuthUser: deleteFirebaseUser,
};

export interface ProviderErasureSummary {
  completed: number;
  skipped: number;
  failed: number;
}

/** Runs one step unless it is already recorded as done. A thrown provider error is stored and counted, never rethrown. */
async function runStep(
  db: Executor,
  userId: string,
  step: repo.ErasureStep,
  action: () => Promise<Outcome>,
  now: Date,
  summary: ProviderErasureSummary,
): Promise<void> {
  try {
    if ((await action()) === 'unconfigured') {
      summary.skipped += 1;
      return;
    }
    await repo.markErasureStepDone(db, userId, step, now);
    summary.completed += 1;
  } catch (err) {
    summary.failed += 1;
    logger.error({ err, userId, step }, 'could not finish account erasure step');
    await repo.recordErasureFailure(db, userId, err instanceof Error ? err.message : 'provider call failed');
  }
}

export async function completeProviderErasure(db: Executor, providers: ErasureProviders, now: Date): Promise<ProviderErasureSummary> {
  const summary: ProviderErasureSummary = { completed: 0, skipped: 0, failed: 0 };
  for (const user of await repo.pendingProviderErasure(db, PROVIDER_BATCH)) {
    if (!user.erasure_assets_deleted_at) await runStep(db, user.id, 'assets', () => providers.deleteAssets(user.id), now, summary);
    if (!user.erasure_auth_deleted_at) await runStep(db, user.id, 'auth', () => providers.deleteAuthUser(user.id), now, summary);
  }
  if (summary.skipped > 0) logger.warn({ skipped: summary.skipped }, 'a provider is not configured; erasure steps stay open until it is');
  return summary;
}
