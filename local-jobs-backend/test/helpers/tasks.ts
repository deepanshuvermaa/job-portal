import { db } from '../../src/platform/db/db';
import { logger } from '../../src/platform/logger';
import { runDueTasks } from '../../src/platform/tasks/runner';
import { TASK_REGISTRY } from '../../src/jobs/task-handlers';

/** Runs every due background task, as the worker would, until none is left. Returns how many finished. */
export async function drainTasks(): Promise<number> {
  let done = 0;
  for (let round = 0; round < 50; round += 1) {
    const summary = await runDueTasks({ db, log: logger, registry: TASK_REGISTRY });
    done += summary.done;
    if (summary.claimed === 0) return done;
  }
  throw new Error('background tasks did not drain in 50 rounds');
}
