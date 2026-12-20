import { istDate } from '../domain/ist';
import type { JobDefinition } from './types';

/** Finished tasks are only useful for a recent look back; dead ones are kept longer so a failure can be looked into. */
export const DONE_RETENTION_DAYS = 14;
export const DEAD_RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;

/** Deletes old finished and dead background tasks. Pending and leased tasks are never touched. */
const job: JobDefinition = {
  name: 'purge-background-tasks',
  schedule: '25 3 * * *',
  period: istDate,
  async run({ db, log, now }) {
    const done = await db
      .deleteFrom('background_tasks')
      .where('processed_at', '<', new Date(now.getTime() - DONE_RETENTION_DAYS * DAY_MS))
      .executeTakeFirst();
    const dead = await db
      .deleteFrom('background_tasks')
      .where('failed_at', '<', new Date(now.getTime() - DEAD_RETENTION_DAYS * DAY_MS))
      .executeTakeFirst();
    log.info({ done: Number(done.numDeletedRows), dead: Number(dead.numDeletedRows) }, 'purged old background tasks');
  },
};

export default job;
