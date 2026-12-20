import { describe, expect, it } from 'vitest';
import { db, useSeededDatabase } from '../../test/helpers/db-test';
import { IDS } from '../../test/helpers/fixtures';
import { logger } from '../platform/logger';
import { runJob } from './runtime/run-job';
import processDeletions from './process-deletions.job';
import purgeJobRuns from './purge-job-runs.job';
import purgeJobViews from './purge-job-views.job';
import purgeOtps from './purge-otps.job';

useSeededDatabase();

const NOW = new Date();
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const env = { db, log: logger };

describe('purge jobs use the retention functions', () => {
  it('purge-otps deletes OTP rows older than 7 days only', async () => {
    await db.insertInto('otp_verifications').values([
      { phone: '9000000001', otp_hash: 'old', purpose: 'login', expires_at: daysAgo(8), created_at: daysAgo(8) },
      { phone: '9000000001', otp_hash: 'new', purpose: 'login', expires_at: daysAgo(-1), created_at: daysAgo(1) },
    ]).execute();
    expect(await runJob(purgeOtps, env, NOW)).toBe('succeeded');
    expect((await db.selectFrom('otp_verifications').select('otp_hash').execute()).map(r => r.otp_hash)).toEqual(['new']);
  });

  it('purge-job-views deletes views older than 90 days only', async () => {
    await db.insertInto('job_views').values([
      { job_id: IDS.J1, worker_id: IDS.W1, viewed_at: daysAgo(91) },
      { job_id: IDS.J1, worker_id: IDS.W2, viewed_at: daysAgo(5) },
    ]).execute();
    expect(await runJob(purgeJobViews, env, NOW)).toBe('succeeded');
    expect(await db.selectFrom('job_views').select('worker_id').execute()).toEqual([{ worker_id: IDS.W2 }]);
  });

  it('process-deletions anonymises due accounts and records the run', async () => {
    await db.updateTable('users').set({ deleted_at: daysAgo(31), deletion_requested_at: daysAgo(31) }).where('id', '=', IDS.W2).execute();
    expect(await runJob(processDeletions, env, NOW)).toBe('succeeded');
    expect((await db.selectFrom('users').select('anonymised_at').where('id', '=', IDS.W2).executeTakeFirstOrThrow()).anonymised_at).not.toBeNull();
    expect(await db.selectFrom('job_runs').select(['job_name', 'status']).execute()).toEqual([{ job_name: 'process-deletions', status: 'succeeded' }]);
  });

  it('purge-job-runs deletes finished runs older than 14 days, keeps recent and running ones, and is safe to repeat', async () => {
    const run = (job_name: string, status: string, days: number) => ({ job_name, period_key: 'p', status, started_at: daysAgo(days) });
    await db.insertInto('job_runs').values([
      run('old-ok', 'succeeded', 15),
      run('old-failed', 'failed', 20),
      run('old-running', 'running', 30),
      run('recent', 'succeeded', 13),
    ]).execute();
    expect(await runJob(purgeJobRuns, env, NOW)).toBe('succeeded');
    const names = async () => (await db.selectFrom('job_runs').select('job_name').orderBy('job_name').execute()).map(r => r.job_name);
    expect(await names()).toEqual(['old-running', 'purge-job-runs', 'recent']);
    expect(await runJob(purgeJobRuns, env, new Date(NOW.getTime() + 86_400_000))).toBe('succeeded');
    expect((await names()).filter(n => n !== 'purge-job-runs')).toEqual(['old-running', 'recent']);
  });
});
