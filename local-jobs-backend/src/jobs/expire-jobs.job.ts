import { istDate } from '../domain/ist';
import { closeOpenApplications } from '../modules/applications/service';
import { enqueueNotification } from '../platform/notify/enqueue';
import type { JobDefinition } from './types';

/** Jobs closed per pass; each job is its own transaction, so one bad row cannot hold the rest. */
const BATCH = 200;

/**
 * Every night (IST) closes open jobs past their expiry date (#5), the way an employer's own close does: waiting
 * applications close with `job_closed` and each worker is told (closeOpenApplications), and the employer gets
 * `job_expired` with the way to open it again. The feed, search and apply already ignore an expired job, so a late run
 * only delays the notices. Safe to rerun: a job is closed only while it is still open and past expiry.
 */
const job: JobDefinition = {
  name: 'expire-jobs',
  schedule: '10 0 * * *',
  period: istDate,
  async run({ db, log, now }) {
    let closed = 0;
    for (;;) {
      const due = await db
        .selectFrom('jobs')
        .select('id')
        .where('status', '=', 'open')
        .where('deleted_at', 'is', null)
        .where('expiry_date', '<=', now)
        .orderBy('expiry_date')
        .limit(BATCH)
        .execute();
      for (const { id } of due) {
        await db.transaction().execute(async trx => {
          const job = await trx
            .updateTable('jobs')
            .set({ status: 'closed' })
            .where('id', '=', id)
            .where('status', '=', 'open')
            .where('expiry_date', '<=', now)
            .returning(['id', 'title', 'employer_id', 'expiry_date'])
            .executeTakeFirst();
          if (!job) return;
          await closeOpenApplications(trx, job.id, job.title, 'job_closed');
          if (job.employer_id) {
            await enqueueNotification(trx, {
              userId: job.employer_id,
              template: 'job_expired',
              params: { jobId: job.id, jobTitle: job.title },
              // Per expiry date, so a job reopened and expired again is announced again.
              dedupeKey: `${job.id}:${job.expiry_date?.toISOString() ?? ''}`,
            });
          }
          closed += 1;
        });
      }
      if (due.length < BATCH) break;
    }
    log.info({ closed }, 'expired jobs closed');
  },
};

export default job;
