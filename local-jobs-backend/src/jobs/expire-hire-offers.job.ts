import { enqueueNotification } from '../platform/notify/enqueue';
import * as applications from '../modules/applications/repository';
import { istDate } from '../domain/ist';
import type { JobDefinition } from './types';

const OFFER_LIFETIME_DAYS = 7;
const DAY_MS = 86_400_000;

/**
 * An employer's hire confirmation the worker has not answered for a week no longer stands: it is cleared,
 * so the employer can offer again or pick someone else, and the employer is told. The application stays
 * as it was. Rerunning finds nothing left to lapse.
 */
const job: JobDefinition = {
  name: 'expire-hire-offers',
  schedule: '30 4 * * *',
  period: istDate,
  async run({ db, log, now }) {
    const lapsed = await db.transaction().execute(async trx => {
      const rows = await applications.lapseStaleOffers(new Date(now.getTime() - OFFER_LIFETIME_DAYS * DAY_MS), trx);
      for (const row of rows) {
        if (!row.employer_id || !row.job_id) continue;
        await enqueueNotification(trx, {
          userId: row.employer_id,
          template: 'hire_offer_lapsed',
          params: {
            applicationId: row.id,
            jobId: row.job_id,
            jobTitle: row.job_title,
            workerName: row.worker_id ? await applications.workerName(row.worker_id, trx) : 'Candidate',
          },
        });
      }
      return rows.length;
    });
    log.info({ lapsed }, 'lapsed unanswered hire offers');
  },
};

export default job;
