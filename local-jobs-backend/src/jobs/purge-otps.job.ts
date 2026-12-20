import { sql } from 'kysely';
import type { JobDefinition } from './types';
import { istDate } from '../domain/ist';

/** OTP rows are only useful for minutes; a week keeps enough history to investigate abuse. */
const RETENTION_DAYS = 7;

const job: JobDefinition = {
  name: 'purge-otps',
  schedule: '30 3 * * *',
  period: istDate,
  async run({ db, log }) {
    const { rows } = await sql<{ deleted: number }>`select public.purge_old_otps(${RETENTION_DAYS}) as deleted`.execute(db);
    log.info({ deleted: rows[0]?.deleted ?? 0 }, 'purged old otp rows');
  },
};

export default job;
