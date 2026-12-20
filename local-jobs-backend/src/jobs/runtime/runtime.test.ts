import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../platform/db/db';
import type { DB } from '../../platform/db/database.types';
import { logger } from '../../platform/logger';
import type { JobDefinition } from '../types';
import { loadJobs } from './loader';
import { istDate, istMonth } from '../../domain/ist';
import { MAX_ATTEMPTS, runJob } from './run-job';
import { startScheduler } from './scheduler';

const NOW = new Date('2026-12-20T09:30:15Z');

const rows = () => db.selectFrom('job_runs').selectAll().orderBy('period_key').execute();

function jobNamed(name: string, run: JobDefinition['run']): JobDefinition {
  return { name, schedule: '0 0 1 1 *', period: istDate, run };
}

/** A second runtime: its own pool, as another Railway instance would have. */
function secondRuntimeDb() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  return { db: new Kysely<DB>({ dialect: new PostgresDialect({ pool }) }), close: () => pool.end() };
}

beforeEach(async () => {
  await db.deleteFrom('job_runs').execute();
});

describe('claiming a period', () => {
  it('runs a job once per period even when two runtimes start it together', async () => {
    const other = secondRuntimeDb();
    let executions = 0;
    const job = jobNamed('twice', async () => {
      executions += 1;
      await new Promise(resolve => setTimeout(resolve, 50));
    });
    try {
      const outcomes = await Promise.all([
        runJob(job, { db, log: logger }, NOW),
        runJob(job, { db: other.db, log: logger }, NOW),
        runJob(job, { db, log: logger }, NOW),
        runJob(job, { db: other.db, log: logger }, NOW),
      ]);
      expect(outcomes.filter(o => o === 'succeeded')).toHaveLength(1);
      expect(outcomes.filter(o => o === 'skipped')).toHaveLength(3);
      expect(executions).toBe(1);
      expect(await rows()).toEqual([expect.objectContaining({ job_name: 'twice', period_key: '2026-12-20', status: 'succeeded', error: null, finished_at: expect.any(Date) })]);
    } finally {
      await other.close();
    }
  });

  it('runs again in the next period', async () => {
    let executions = 0;
    const job = jobNamed('daily', async () => void (executions += 1));
    await runJob(job, { db, log: logger }, NOW);
    await runJob(job, { db, log: logger }, new Date(NOW.getTime() + 86_400_000));
    expect(executions).toBe(2);
    expect((await rows()).map(r => r.period_key)).toEqual(['2026-12-20', '2026-12-21']);
  });

  it('hands the job the fixed time, a period key and a database', async () => {
    let seen: { now: Date; periodKey: string } | undefined;
    await runJob(jobNamed('ctx', async ctx => void (seen = { now: ctx.now, periodKey: ctx.periodKey })), { db, log: logger }, NOW);
    expect(seen).toEqual({ now: NOW, periodKey: '2026-12-20' });
  });
});

describe('failure', () => {
  it('records the error, does not throw and does not retry the same period straight away', async () => {
    let executions = 0;
    const job = jobNamed('boom', async () => {
      executions += 1;
      throw new Error('provider is down');
    });
    expect(await runJob(job, { db, log: logger }, NOW)).toBe('failed');
    expect(await runJob(job, { db, log: logger }, NOW)).toBe('skipped');
    expect(executions).toBe(1);
    expect(await rows()).toEqual([expect.objectContaining({ status: 'failed', error: 'provider is down', finished_at: expect.any(Date) })]);
  });

  it('retries a failed period after 15 minutes, up to the attempt limit', async () => {
    let executions = 0;
    const job = jobNamed('flaky', async () => {
      executions += 1;
      throw new Error('still down');
    });
    const ageFailure = () =>
      db.updateTable('job_runs').set({ finished_at: sql`now() - interval '16 minutes'` }).where('job_name', '=', 'flaky').execute();
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      expect(await runJob(job, { db, log: logger }, NOW)).toBe('failed');
      await ageFailure();
    }
    expect(await runJob(job, { db, log: logger }, NOW)).toBe('skipped');
    expect(executions).toBe(MAX_ATTEMPTS);
    expect(await rows()).toEqual([expect.objectContaining({ status: 'failed', attempts: MAX_ATTEMPTS })]);
  });

  it('takes over a run left running for 2 hours by a dead worker, but not a live one', async () => {
    const job = jobNamed('orphaned', async () => undefined);
    const period = istDate(NOW);
    await db.insertInto('job_runs').values({ job_name: 'orphaned', period_key: period, started_at: sql`now() - interval '10 minutes'` }).execute();
    expect(await runJob(job, { db, log: logger }, NOW)).toBe('skipped');
    await db.updateTable('job_runs').set({ started_at: sql`now() - interval '3 hours'` }).where('job_name', '=', 'orphaned').execute();
    expect(await runJob(job, { db, log: logger }, NOW)).toBe('succeeded');
    expect(await rows()).toEqual([expect.objectContaining({ status: 'succeeded', attempts: 2 })]);
  });

  it('keeps going with other jobs after one fails', async () => {
    await runJob(jobNamed('bad', async () => Promise.reject(new Error('x'))), { db, log: logger }, NOW);
    expect(await runJob(jobNamed('good', async () => undefined), { db, log: logger }, NOW)).toBe('succeeded');
  });
});

describe('loading jobs', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach(d => rmSync(d, { recursive: true, force: true })));

  function jobsDir(files: Record<string, string>): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'jobs-'));
    dirs.push(dir);
    for (const [name, body] of Object.entries(files)) writeFileSync(path.join(dir, name), body);
    return dir;
  }

  /** What `tsc` emits for `export default job`: CommonJS with an __esModule flag. */
  const compiled = (name: string, schedule = '*/30 * * * * *') =>
    `"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.default={name:${JSON.stringify(name)},schedule:${JSON.stringify(schedule)},period:()=>"p",run:async()=>{}};`;

  it('loads every compiled *.job.js and ignores everything else', async () => {
    const dir = jobsDir({
      'alpha.job.js': compiled('alpha'),
      'beta.job.js': compiled('beta', '0 9 * * *'),
      'alpha.job.d.ts': 'export {}',
      'alpha.job.js.map': '{}',
      'types.js': 'throw new Error("must not be loaded")',
      'helper.js': 'throw new Error("must not be loaded")',
    });
    expect((await loadJobs(dir)).map(j => j.name)).toEqual(['alpha', 'beta']);
  });

  it('refuses a job whose name differs from its file, an invalid schedule or a missing default', async () => {
    await expect(loadJobs(jobsDir({ 'one.job.js': compiled('two') }))).rejects.toThrow(/named "one"/);
    await expect(loadJobs(jobsDir({ 'one.job.js': compiled('one', 'every day') }))).rejects.toThrow(/cron/);
    await expect(loadJobs(jobsDir({ 'one.job.js': 'exports.x = 1;' }))).rejects.toThrow(/default export/);
  });

  it('loads the real jobs in src/jobs', async () => {
    const names = (await loadJobs(path.resolve(__dirname, '..'))).map(j => j.name);
    expect(names).toEqual(expect.arrayContaining(['process-deletions', 'purge-job-runs', 'purge-job-views', 'purge-otps']));
  });
});

describe('scheduler', () => {
  it('starts and stops cleanly, waiting for nothing when idle', async () => {
    const scheduler = startScheduler([jobNamed('idle', async () => undefined)], { db, log: logger });
    await expect(scheduler.stop()).resolves.toBeUndefined();
  });
});

describe('period keys are IST', () => {
  it('uses the Indian calendar day and month', () => {
    const lateEvening = new Date('2026-12-31T20:00:00Z');
    expect(istDate(lateEvening)).toBe('2027-01-01');
    expect(istMonth(lateEvening)).toBe('2027-01');
  });
});
