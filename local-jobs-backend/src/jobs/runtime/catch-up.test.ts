/**
 * #10: a daily or monthly job runs only when its cron minute ticks. A worker that was down then (a deploy at 00:05 on
 * the 1st, a crash before 09:00) skipped the period for good, and a failed daily run was never retried because nothing
 * called it again that day. The catch-up sweep runs any coarse job whose fire time in the current period has passed and
 * whose period has not succeeded; job_runs' claim keeps it to one run per period.
 */
import cron, { type ScheduledTask } from 'node-cron';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../platform/db/db';
import { logger } from '../../platform/logger';
import { istDate, istMonth } from '../../domain/ist';
import type { JobDefinition } from '../types';
import { createCatchUp, lastFireAt } from './scheduler';

const env = { db, log: logger };
const ist = (local: string) => new Date(`${local}+05:30`);
const tasks: ScheduledTask[] = [];
const scheduled = (def: JobDefinition) => {
  const task = cron.createTask(def.schedule, () => undefined, { timezone: 'Asia/Kolkata', name: def.name });
  tasks.push(task);
  return { def, task };
};
function counting(name: string, schedule: string, period: (now: Date) => string, run: () => Promise<void> = async () => undefined) {
  const calls: string[] = [];
  const def: JobDefinition = { name, schedule, period, run: async ({ periodKey }) => (calls.push(periodKey), run()) };
  return { def, calls };
}

beforeEach(async () => {
  await db.deleteFrom('job_runs').execute();
});
afterEach(async () => {
  await Promise.all(tasks.splice(0).map(t => t.destroy()));
});

describe('lastFireAt', () => {
  it('finds the latest scheduled minute at or before now, in IST', () => {
    const { task } = scheduled(counting('daily-9', '0 9 * * *', istDate).def);
    expect(lastFireAt(task, ist('2026-12-20T11:00:00'))).toEqual(ist('2026-12-20T09:00:00'));
    expect(lastFireAt(task, ist('2026-12-20T08:59:59'))).toEqual(ist('2026-12-19T09:00:00'));
    const monthly = scheduled(counting('monthly', '5 0 1 * *', istMonth).def).task;
    expect(lastFireAt(monthly, ist('2026-12-03T10:00:00'))).toEqual(ist('2026-12-01T00:05:00'));
  });
});

describe('#10 catch-up for missed daily and monthly runs', () => {
  it('runs a daily job whose time today passed while the worker was down, once', async () => {
    const daily = counting('digest-like', '0 9 * * *', istDate);
    const sweep = createCatchUp([scheduled(daily.def)], env);
    await sweep(ist('2026-12-20T11:00:00'));
    await sweep(ist('2026-12-20T11:15:00'));
    expect(daily.calls).toEqual(['2026-12-20']);
  });

  it('does not run a daily job early: before today’s time, yesterday’s missed run is not today’s', async () => {
    const daily = counting('digest-early', '0 9 * * *', istDate);
    await createCatchUp([scheduled(daily.def)], env)(ist('2026-12-20T08:00:00'));
    expect(daily.calls).toEqual([]);
  });

  it('runs the monthly grant on the 3rd when the worker was down on the 1st', async () => {
    const monthly = counting('grant-like', '5 0 1 * *', istMonth);
    await createCatchUp([scheduled(monthly.def)], env)(ist('2026-12-03T10:00:00'));
    expect(monthly.calls).toEqual(['2026-12']);
  });

  it('leaves a period that already succeeded alone', async () => {
    const daily = counting('done-today', '0 9 * * *', istDate);
    await db.insertInto('job_runs').values({ job_name: 'done-today', period_key: '2026-12-20', status: 'succeeded' }).execute();
    await createCatchUp([scheduled(daily.def)], env)(ist('2026-12-20T11:00:00'));
    expect(daily.calls).toEqual([]);
  });

  it('retries a failed daily run on a later sweep, which the cron tick alone never did', async () => {
    let fail = true;
    const daily = counting('flaky', '0 9 * * *', istDate, async () => {
      if (fail) throw new Error('provider down');
    });
    const sweep = createCatchUp([scheduled(daily.def)], env);
    await sweep(ist('2026-12-20T09:00:00'));
    // The runtime waits RETRY_AFTER (15 minutes, by the database clock) before a failed period may run again.
    await db.updateTable('job_runs').set({ finished_at: new Date(Date.now() - 16 * 60_000) }).execute();
    fail = false;
    await sweep(ist('2026-12-20T09:30:00'));
    expect(daily.calls).toEqual(['2026-12-20', '2026-12-20']);
    expect((await db.selectFrom('job_runs').select('status').executeTakeFirstOrThrow()).status).toBe('succeeded');
  });

  it('ignores jobs that run every few minutes or seconds: their next tick is the catch-up', async () => {
    const frequent = counting('dispatch-like', '*/30 * * * * *', now => now.toISOString());
    const quarter = counting('reminders-like', '*/15 * * * *', now => now.toISOString());
    await createCatchUp([scheduled(frequent.def), scheduled(quarter.def)], env)(ist('2026-12-20T11:00:07'));
    expect([...frequent.calls, ...quarter.calls]).toEqual([]);
  });
});
