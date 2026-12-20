import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import purge, { DEAD_RETENTION_DAYS, DONE_RETENTION_DAYS } from '../../jobs/purge-background-tasks.job';
import { logger } from '../logger';
import { enqueueTask } from './enqueue';
import { BATCH_SIZE, LEASE_MS, MAX_ATTEMPTS, MAX_TASK_RUN_MS, runDueTasks, taskRegistry } from './runner';
import { defineTask, type TaskResult } from './types';

const reportError = vi.hoisted(() => vi.fn());
vi.mock('../sentry', () => ({ reportError }));

useSeededDatabase();

beforeEach(() => reportError.mockReset());

const T0 = new Date('2026-12-21T06:00:00Z');
const DAY_MS = 86_400_000;

/** A stand-in `job_published` handler that records its payloads; `behaviour` decides each call's result. */
function probe(behaviour: () => Promise<TaskResult> | TaskResult = () => 'done', maxRunMs = 1000) {
  const calls: { jobId: string }[] = [];
  const handler = defineTask({
    kind: 'job_published',
    maxRunMs,
    async run({ payload }) {
      calls.push(payload);
      return behaviour();
    },
  });
  return { calls, registry: taskRegistry([handler]) };
}
const due = { runAfter: new Date(T0.getTime() - 1000) };
const add = async (n = 1) => {
  for (let i = 0; i < n; i += 1) await enqueueTask(db, 'job_published', { jobId: `p-${i}` }, due);
};
const rows = () => db.selectFrom('background_tasks').selectAll().orderBy('payload').execute();
const fixed = (at: Date) => () => at;

describe('background tasks: claim and outcome', () => {
  it('runs a due task once and marks it done', async () => {
    const { calls, registry } = probe();
    await add();
    expect(await runDueTasks({ db, log: logger, registry, clock: fixed(T0) })).toEqual({ claimed: 1, done: 1, failed: 0, released: 0 });
    expect(calls).toEqual([{ jobId: 'p-0' }]);
    expect(await runDueTasks({ db, log: logger, registry, clock: fixed(T0) })).toMatchObject({ claimed: 0 });
    expect((await rows())[0]).toMatchObject({ processed_at: expect.any(Date), lease_token: null, failed_at: null });
  });

  it('leaves kinds without a handler pending and untouched', async () => {
    // The probe registry handles only job_published; an aadhaar_ocr task has no handler in it.
    const { registry } = probe();
    await enqueueTask(db, 'aadhaar_ocr', { userId: IDS.W1, ref: 'cld:test' }, due);
    expect(await runDueTasks({ db, log: logger, registry, clock: fixed(T0) })).toMatchObject({ claimed: 0 });
    expect((await rows())[0]).toMatchObject({ attempts: 0, lease_token: null, processed_at: null });
  });

  it('dedupes on (kind, dedupe key) only when a key is given', async () => {
    await enqueueTask(db, 'job_published', { jobId: 'j' }, { dedupeKey: 'k' });
    await enqueueTask(db, 'job_published', { jobId: 'j' }, { dedupeKey: 'k' });
    await enqueueTask(db, 'job_published', { jobId: 'j' });
    await enqueueTask(db, 'job_published', { jobId: 'j' });
    expect(await rows()).toHaveLength(3);
  });

  it('`continue` asks to run again soon without spending an attempt', async () => {
    let n = 0;
    const { registry } = probe(() => (++n === 1 ? 'continue' : 'done'));
    await add();
    await runDueTasks({ db, log: logger, registry, clock: fixed(T0) });
    expect((await rows())[0]).toMatchObject({ attempts: 0, processed_at: null, run_after: T0 });
    await runDueTasks({ db, log: logger, registry, clock: fixed(T0) });
    expect((await rows())[0].processed_at).toBeInstanceOf(Date);
  });
});

describe('background tasks: the lease fits the batch (the #9 lesson)', () => {
  it('leases a full batch for its worst case', () => {
    expect(LEASE_MS).toBeGreaterThan(BATCH_SIZE * MAX_TASK_RUN_MS);
  });

  it('refuses a handler whose bound is above what a lease can hold', () => {
    expect(() => taskRegistry([{ kind: 'job_published', maxRunMs: MAX_TASK_RUN_MS + 1, run: async () => 'done' }])).toThrow(/maxRunMs/);
    const h = defineTask({ kind: 'job_published', maxRunMs: 10, run: async () => 'done' });
    expect(() => taskRegistry([h, h])).toThrow(/twice/);
  });

  it('hands back, without starting, a task that could no longer finish inside the lease', async () => {
    const { calls, registry } = probe(() => 'done', MAX_TASK_RUN_MS);
    await add(3);
    // The first task overruns its bound so badly that the rest no longer fit in what is left of the lease.
    const times = [T0, T0, new Date(T0.getTime() + LEASE_MS - MAX_TASK_RUN_MS + 1)];
    let i = 0;
    const clock = () => times[Math.min(i++, times.length - 1)];
    const summary = await runDueTasks({ db, log: logger, registry, clock });
    expect(summary).toMatchObject({ claimed: 3, done: 1, released: 2 });
    expect(calls).toHaveLength(1);
    const pending = (await rows()).filter(r => r.processed_at === null);
    expect(pending).toHaveLength(2);
    for (const row of pending) expect(row).toMatchObject({ lease_token: null, attempts: 0 });
  });

  it('a runner whose lease was taken over cannot record over the new holder', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => (release = resolve));
    const slow = probe(async (): Promise<TaskResult> => {
      await gate;
      return 'done';
    });
    await add();
    const first = runDueTasks({ db, log: logger, registry: slow.registry, clock: fixed(T0) });
    await vi.waitFor(() => expect(slow.calls).toHaveLength(1));
    // The lease ran out (the first runner hung) and a second runner took the task and failed it.
    await db.updateTable('background_tasks').set({ run_after: T0 }).execute();
    const second = probe(() => {
      throw new Error('provider down');
    });
    await runDueTasks({ db, log: logger, registry: second.registry, clock: fixed(T0) });
    release();
    await first;
    expect((await rows())[0]).toMatchObject({ processed_at: null, attempts: 1, last_error: 'provider down' });
  });
});

describe('background tasks: retries and dead tasks', () => {
  it('retries with backoff, then marks the task dead and reports it at error level', async () => {
    const error = vi.spyOn(logger, 'error');
    const { calls, registry } = probe(() => {
      throw new Error('boom');
    });
    await add();
    let now = T0;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      expect(await runDueTasks({ db, log: logger, registry, clock: () => now })).toMatchObject({ claimed: 1, failed: 1 });
      const [row] = await rows();
      expect(row.attempts).toBe(attempt);
      if (attempt < MAX_ATTEMPTS) {
        expect(row.run_after.getTime()).toBeGreaterThan(now.getTime());
        expect(await runDueTasks({ db, log: logger, registry, clock: () => now })).toMatchObject({ claimed: 0 });
        now = row.run_after;
      }
    }
    expect(calls).toHaveLength(MAX_ATTEMPTS);
    expect((await rows())[0]).toMatchObject({ failed_at: expect.any(Date), processed_at: null, last_error: 'boom' });
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ kind: 'job_published', attempts: MAX_ATTEMPTS }), 'background task dead after its last attempt');
    expect(reportError).toHaveBeenLastCalledWith(expect.objectContaining({ message: expect.stringContaining('is dead after 5 attempts: boom') }));
    expect(await runDueTasks({ db, log: logger, registry, clock: () => new Date(now.getTime() + DAY_MS) })).toMatchObject({ claimed: 0 });
    error.mockRestore();
  });
});

describe('background tasks: retention', () => {
  it(`deletes done tasks after ${DONE_RETENTION_DAYS} days and dead ones after ${DEAD_RETENTION_DAYS}, never pending ones`, async () => {
    const ago = (days: number) => new Date(T0.getTime() - days * DAY_MS);
    await db
      .insertInto('background_tasks')
      .values([
        { kind: 'job_published', payload: { jobId: 'done-old' }, processed_at: ago(DONE_RETENTION_DAYS + 1) },
        { kind: 'job_published', payload: { jobId: 'done-new' }, processed_at: ago(DONE_RETENTION_DAYS - 1) },
        { kind: 'job_published', payload: { jobId: 'dead-mid' }, failed_at: ago(DONE_RETENTION_DAYS + 1) },
        { kind: 'job_published', payload: { jobId: 'dead-old' }, failed_at: ago(DEAD_RETENTION_DAYS + 1) },
        { kind: 'job_published', payload: { jobId: 'pending-old' }, run_after: ago(90), created_at: ago(90) },
      ])
      .execute();
    await purge.run({ db, log: logger, now: T0, periodKey: purge.period(T0) });
    expect((await rows()).map(r => (r.payload as { jobId: string }).jobId).sort()).toEqual(['dead-mid', 'done-new', 'pending-old']);
  });
});
