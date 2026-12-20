import cron, { type ScheduledTask } from 'node-cron';
import type { JobDefinition } from '../types';
import { runJob, type RuntimeEnv } from './run-job';

export interface Scheduler {
  /** Stops scheduling and waits for runs already in progress. */
  stop(): Promise<void>;
}

/** How often the catch-up sweep looks for missed or failed daily and monthly periods (#10). */
export const CATCH_UP_EVERY_MS = 15 * 60_000;
/** Only jobs that fire at most hourly are swept; a frequent job's next tick is its own catch-up. */
const COARSE_GAP_MS = 60 * 60_000;
/** Far enough back for a monthly schedule. */
const LOOK_BACK_MS = 32 * 86_400_000;
const MINUTE_MS = 60_000;

/**
 * The latest whole minute at or before `now` that the task's schedule matches (in its timezone), searching back to
 * `notBefore` or LOOK_BACK_MS; null when there is none. Five-field schedules fire at second 0.
 */
export function lastFireAt(task: Pick<ScheduledTask, 'match'>, now: Date, notBefore?: Date): Date | null {
  const floor = Math.max(now.getTime() - LOOK_BACK_MS, notBefore?.getTime() ?? -Infinity);
  for (let at = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS; at >= floor; at -= MINUTE_MS) {
    if (task.match(new Date(at))) return new Date(at);
  }
  return null;
}

const isCoarse = (task: ScheduledTask): boolean => {
  const [first, second] = task.getNextRuns(2);
  return first !== undefined && second !== undefined && second.getTime() - first.getTime() >= COARSE_GAP_MS;
};

/**
 * Builds the catch-up sweep (#10). For each daily or monthly job whose scheduled time in the current period has passed,
 * it calls runJob for that period: a period that already succeeded, or is running, is skipped by job_runs' claim; one
 * that never ran (the worker was down at the cron minute) runs now; one that failed is retried within run-job's limits,
 * which a once-a-day cron tick never did. Runs one job at a time.
 */
export function createCatchUp(entries: { def: JobDefinition; task: ScheduledTask }[], env: RuntimeEnv): (now: Date) => Promise<void> {
  const coarse = entries.filter(({ task }) => isCoarse(task));
  const lastSeen = new Map<string, Date>();
  return async (now: Date) => {
    for (const { def, task } of coarse) {
      const fired = lastFireAt(task, now, lastSeen.get(def.name)) ?? lastSeen.get(def.name) ?? null;
      if (!fired) continue;
      lastSeen.set(def.name, fired);
      if (def.period(fired) !== def.period(now)) continue;
      await runJob(def, env, now);
    }
  };
}

/**
 * Schedules every job on its cron expression in IST. `noOverlap` keeps a slow run from stacking on itself. A catch-up
 * sweep runs at start and every CATCH_UP_EVERY_MS, so a period missed while the worker was down still runs.
 */
export function startScheduler(jobs: JobDefinition[], env: RuntimeEnv): Scheduler {
  const inFlight = new Set<Promise<unknown>>();
  const track = (run: Promise<unknown>) => {
    const tracked = run.finally(() => inFlight.delete(tracked));
    inFlight.add(tracked);
    return tracked;
  };
  const entries = jobs.map(def => ({
    def,
    task: cron.schedule(def.schedule, () => track(runJob(def, env, new Date())), { timezone: 'Asia/Kolkata', name: def.name, noOverlap: true }),
  }));
  const catchUp = createCatchUp(entries, env);
  let sweeping = false;
  const sweep = () => {
    if (sweeping) return;
    sweeping = true;
    track(catchUp(new Date()).catch(err => env.log.error({ err }, 'catch-up sweep failed')).finally(() => (sweeping = false)));
  };
  sweep();
  const timer = setInterval(sweep, CATCH_UP_EVERY_MS);
  timer.unref();
  env.log.info({ jobs: jobs.map(j => j.name) }, 'scheduler started');
  return {
    async stop() {
      clearInterval(timer);
      await Promise.all(entries.map(({ task }) => task.destroy()));
      await Promise.allSettled([...inFlight]);
    },
  };
}
