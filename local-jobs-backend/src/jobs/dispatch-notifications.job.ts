import { config } from '../platform/config';
import { buildNotifiers } from '../platform/notify/notifiers';
import { dispatchDue } from '../platform/notify/dispatch';
import type { JobDefinition } from './types';

const SLOT_SECONDS = 30;

const job: JobDefinition = {
  name: 'dispatch-notifications',
  // node-cron's six-field form: every 30 seconds.
  schedule: '*/30 * * * * *',
  // One claim per 30-second slot, so two worker instances do not both run the same slot.
  period: now => new Date(Math.floor(now.getTime() / (SLOT_SECONDS * 1000)) * SLOT_SECONDS * 1000).toISOString(),
  async run({ db, log, now }) {
    const { claimed, sent } = await dispatchDue({ db, notifiers: buildNotifiers(config), now, log });
    if (claimed > 0) log.info({ claimed, sent }, 'notifications dispatched');
  },
};

export default job;
