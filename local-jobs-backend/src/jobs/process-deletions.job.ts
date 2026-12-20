import { anonymiseDueAccounts } from '../modules/account/service';
import type { JobDefinition } from './types';
import { istDate } from '../domain/ist';

const job: JobDefinition = {
  name: 'process-deletions',
  schedule: '50 3 * * *',
  period: istDate,
  async run({ db, log, now }) {
    const done = await anonymiseDueAccounts(db, now);
    log.info({ anonymised: done }, 'processed account deletions');
  },
};

export default job;
