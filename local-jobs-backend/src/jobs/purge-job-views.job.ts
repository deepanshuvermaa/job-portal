import { sql } from 'kysely';
import type { JobDefinition } from './types';
import { istDate } from '../domain/ist';

const RETENTION_DAYS = 90;

const job: JobDefinition = {
  name: 'purge-job-views',
  schedule: '40 3 * * *',
  period: istDate,
  async run({ db, log }) {
    const { rows } = await sql<{ deleted: number }>`select public.purge_old_job_views(${RETENTION_DAYS}) as deleted`.execute(db);
    log.info({ deleted: rows[0]?.deleted ?? 0 }, 'purged old job views');
  },
};

export default job;
