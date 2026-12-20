/**
 * The background half of the app: every scheduled job in src/jobs, including the background-task runner. Started by
 * server.ts (one service, RUN_WORKER on) or by worker.ts (a worker-only replica).
 */
import path from 'node:path';
import { initFirebase } from './platform/auth/firebase';
import { db } from './platform/db/db';
import { logger } from './platform/logger';
import { loadJobs } from './jobs/runtime/loader';
import { startScheduler, type Scheduler } from './jobs/runtime/scheduler';

export async function startBackground(): Promise<Scheduler> {
  // Account erasure runs here and deletes the Firebase Auth user; without this it skips that step forever (#4).
  initFirebase();
  const jobs = await loadJobs(path.join(__dirname, 'jobs'));
  return startScheduler(jobs, { db, log: logger });
}
