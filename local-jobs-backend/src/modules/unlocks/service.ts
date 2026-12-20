import { LIMITS } from '../../domain/constants';
import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { enqueueNotification } from '../../platform/notify/enqueue';
import * as repo from './repository';
import type { UnlockInput } from './schemas';

/** Numbers are stored as 10 digits or with a country code; wa.me needs the country code and nothing else. */
export function whatsappUrl(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const national = digits.slice(-10);
  return `https://wa.me/91${national}`;
}

async function requireWorker(workerId: string) {
  const worker = await repo.findWorker(workerId);
  if (!worker || worker.role !== 'worker' || !worker.is_active) throw AppError.notFound('Worker not found');
  return worker;
}

/**
 * The employer may unlock a worker who applied to one of their jobs, or an approved (browsable)
 * worker. Returns the application to link, if any.
 */
async function assertEligible(employerId: string, input: UnlockInput, verification: string | null): Promise<string | null> {
  const application = await repo.findApplicationOnEmployerJob(employerId, input.worker_id, input.application_id ?? null);
  if (input.application_id && !application) throw AppError.validation('That application does not link these two people');
  if (application) return application.id;
  if (verification !== 'approved') throw AppError.forbidden('You can unlock workers who applied to your jobs or have an ID check');
  return null;
}

/** One credit per worker, once. A repeat call (or a double tap) costs nothing and returns already: true. */
export async function unlock(employerId: string, input: UnlockInput) {
  const worker = await requireWorker(input.worker_id);
  const existing = await repo.findUnlock(employerId, input.worker_id);
  if (existing) return { unlock_id: existing.id, already: true };
  const applicationId = await assertEligible(employerId, input, worker.verification_status);

  return inTransaction(async trx => {
    const result = await repo.unlockContact(
      { employerId, workerId: input.worker_id, applicationId, dailyLimit: LIMITS.UNLOCKS_PER_DAY, unlinkedDailyLimit: LIMITS.UNLOCKS_UNLINKED_PER_DAY },
      trx,
    );
    if (!result.already) {
      await enqueueNotification(trx, {
        userId: input.worker_id,
        template: 'contact_unlocked',
        params: { employerName: await repo.employerName(employerId, trx) },
        dedupeKey: employerId,
      });
    }
    return result;
  });
}

/** The number is only ever returned to an employer who unlocked it (or held an approved legacy connection). */
export async function contact(employerId: string, workerId: string) {
  const worker = await requireWorker(workerId);
  if (await repo.isRevoked(employerId, workerId)) throw new AppError('CONTACT_REVOKED', 403, 'This contact is no longer available to you');
  const unlocked = (await repo.findUnlock(employerId, workerId)) || (await repo.hasApprovedConnection(employerId, workerId));
  if (!unlocked) throw AppError.forbidden('Unlock this contact first');
  return { phone: worker.phone, whatsapp_url: whatsappUrl(worker.phone) };
}

export async function unlockedWorkers(employerId: string) {
  return { worker_ids: await repo.listWorkerIds(employerId) };
}
