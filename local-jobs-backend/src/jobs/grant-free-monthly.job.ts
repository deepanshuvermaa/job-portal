import { sql } from 'kysely';
import { istMonth } from '../domain/ist';
import { grantFreeMonthlyCredits } from '../modules/billing/repository';
import type { JobDefinition } from './types';

/**
 * The 1st of every month (IST): each live employer without an active paid plan gets the free plan's credits, while
 * employer payments are on. Turning payments on mid-month grants the same month (billing service, #14); the per-month
 * ledger ref keeps a rerun, that grant and the employer starting the free plan themselves from granting twice.
 */
const job: JobDefinition = {
  name: 'grant-free-monthly',
  schedule: '5 0 1 * *',
  period: istMonth,
  async run({ db, log, now }) {
    const { rows: switches } = await sql<{ on: boolean }>`select employer_payments_enabled() as on`.execute(db);
    if (!switches[0]?.on) {
      log.info('free monthly credits skipped: employer payments are switched off');
      return;
    }
    const employers = await grantFreeMonthlyCredits(db, now);
    log.info({ employers }, 'free monthly credits granted');
  },
};

export default job;
