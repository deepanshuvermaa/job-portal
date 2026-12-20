import type { JobDefinition } from './types';
import { istDate } from '../domain/ist';

/**
 * The dispatcher alone adds about 2,880 rows a day, and nobody reads a run older than two weeks.
 * A run still marked `running` is kept: it may be a crashed worker the owner wants to see.
 */
const RETENTION_DAYS = 14;
const DAY_MS = 86_400_000;

const job: JobDefinition = {
  name: 'purge-job-runs',
  schedule: '20 3 * * *',
  period: istDate,
  async run({ db, log, now }) {
    const result = await db
      .deleteFrom('job_runs')
      .where('started_at', '<', new Date(now.getTime() - RETENTION_DAYS * DAY_MS))
      .where('status', '<>', 'running')
      .executeTakeFirst();
    log.info({ deleted: Number(result.numDeletedRows) }, 'purged old job runs');
  },
};

export default job;
