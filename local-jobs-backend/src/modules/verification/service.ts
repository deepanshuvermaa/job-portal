import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { audit } from '../admin/repository';
import * as repo from './repository';

/** A rejected worker or employer sends their profile for review again after fixing what the admin named. */
export async function resubmit(userId: string, role: 'worker' | 'employer') {
  const table = role === 'worker' ? 'worker_profiles' : 'employer_profiles';
  await inTransaction(async trx => {
    if (!(await repo.resubmit(table, userId, trx))) throw AppError.conflict('There is nothing to send again. Your profile is not rejected.');
    await audit({ adminId: null, action: `${role}_verification_resubmitted`, targetType: 'user', targetId: userId, details: { from: 'rejected', to: 'pending' } }, trx);
  });
  return { message: 'Sent for review again' };
}
