import { runDueTasks } from '../platform/tasks/runner';
import { TASK_REGISTRY } from './task-handlers';
import type { JobDefinition } from './types';

const SLOT_SECONDS = 30;
/** Stop leasing new batches after this long, so one run does not hold the slot; leased tasks still finish. */
const CLAIM_WINDOW_MS = 20_000;

/** Runs due background tasks every 30 seconds, batch after batch while there is work and time. */
const job: JobDefinition = {
  name: 'run-background-tasks',
  // node-cron's six-field form: every 30 seconds.
  schedule: '*/30 * * * * *',
  period: now => new Date(Math.floor(now.getTime() / (SLOT_SECONDS * 1000)) * SLOT_SECONDS * 1000).toISOString(),
  async run({ db, log }) {
    const started = Date.now();
    let claimed = 0;
    let done = 0;
    for (;;) {
      const summary = await runDueTasks({ db, log, registry: TASK_REGISTRY });
      claimed += summary.claimed;
      done += summary.done;
      if (summary.claimed === 0 || summary.released > 0 || Date.now() - started > CLAIM_WINDOW_MS) break;
    }
    if (claimed > 0) log.info({ claimed, done }, 'background tasks run');
  },
};

export default job;
