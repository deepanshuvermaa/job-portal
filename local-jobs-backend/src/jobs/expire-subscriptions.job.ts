import { istDate } from '../domain/ist';
import type { JobDefinition } from './types';

/** Daily: an active subscription past its expiry becomes `expired`. Free plans have no expiry. */
const job: JobDefinition = {
  name: 'expire-subscriptions',
  schedule: '15 0 * * *',
  period: istDate,
  async run({ db, log, now }) {
    const expired = await db
      .updateTable('subscriptions')
      .set({ status: 'expired' })
      .where('status', '=', 'active')
      .where('expires_at', '<', now)
      .executeTakeFirst();
    log.info({ expired: Number(expired.numUpdatedRows) }, 'subscriptions expired');
  },
};

export default job;
