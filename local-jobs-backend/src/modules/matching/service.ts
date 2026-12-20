import { AppError } from '../../platform/http/app-error';
import type { Pagination } from '../../platform/http/pagination';
import { inTransaction, isRaised } from '../../platform/db/db';
import { enqueueNotification } from '../../platform/notify/enqueue';
import { withEmployer } from '../jobs/discovery.service';
import * as jobsRepo from '../jobs/repository';
import { assertOwnedJob } from '../jobs/service';
import * as repo from './repository';

/** Workers ranked for the employer's own open job. Phone numbers stay hidden until an unlock. */
export async function suggestedWorkers(employerId: string, jobId: string, page: Pagination) {
  const job = await assertOwnedJob(jobId, employerId);
  if (job.status !== 'open') throw new AppError('JOB_NOT_OPEN', 409, 'Suggestions are shown for open jobs only');
  const { rows, total } = await repo.suggestedWorkers(jobId, employerId, page);
  return { rows: rows.map(({ total_matches: _total, ...worker }) => worker), page: { ...page, total } };
}

/**
 * Invites a worker to apply: one row per (job, worker), at most INVITES_PER_DAY new ones per employer per IST day.
 * Inviting again is a no-op that sends nothing. The WhatsApp/in-app message is queued in the same transaction.
 */
export async function invite(employerId: string, jobId: string, workerId: string): Promise<{ invited: true; already: boolean }> {
  await assertOwnedJob(jobId, employerId);
  try {
    return await inTransaction(async trx => {
      const { created } = await repo.sendInvite(trx, employerId, jobId, workerId);
      if (created) {
        const job = await repo.inviteContext(trx, jobId);
        await enqueueNotification(trx, {
          userId: workerId,
          template: 'job_invite',
          params: { jobId, jobTitle: job?.title ?? '', employerName: job?.business_name ?? '', city: job?.city ?? '' },
          dedupeKey: jobId,
        });
      }
      return { invited: true as const, already: !created };
    });
  } catch (err) {
    // The shared message speaks to the worker ("You have already applied"); this one speaks to the employer.
    if (isRaised(err, 'ALREADY_APPLIED')) throw new AppError('ALREADY_APPLIED', 409, 'This worker has already applied to this job');
    if (isRaised(err, 'WORKER_EXCLUDED')) throw new AppError('WORKER_EXCLUDED', 409, "This worker can't be invited to this job.");
    throw err;
  }
}

export async function myInvites(workerId: string) {
  return (await jobsRepo.invitedJobs(workerId)).map(withEmployer);
}
