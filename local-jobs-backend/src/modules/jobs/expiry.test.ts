/**
 * #5: jobs never expired. New jobs had no expiry_date and nothing closed a job past one, so listings stayed live
 * forever. Now: posting sets now + LIMITS.JOB_DEFAULT_LIFETIME_DAYS, a daily task closes open jobs past expiry (their
 * waiting applications close with `job_closed`, the employer gets `job_expired`), and the feed, search, recommendations
 * and apply ignore an expired job even before the task has run.
 */
import { describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { givePlan } from '../../../test/helpers/hire-loop';
import { LIMITS } from '../../domain/constants';
import expireJobs from '../../jobs/expire-jobs.job';
import { logger } from '../../platform/logger';

useSeededDatabase();

const DAY_MS = 86_400_000;
const newJob = { title: 'Tempo Driver', description: 'Drive', job_type: 'driver', employment_type: 'full-time', city: 'Pune' };
const jobRow = (id: string) => db.selectFrom('jobs').select(['status', 'expiry_date']).where('id', '=', id).executeTakeFirstOrThrow();
/** Moves the job's expiry into the past without going through a status change. */
const expire = (id: string, daysAgo = 1) => db.updateTable('jobs').set({ expiry_date: new Date(Date.now() - daysAgo * DAY_MS) }).where('id', '=', id).execute();
const runExpiry = (now = new Date()) => expireJobs.run({ db, log: logger, now, periodKey: expireJobs.period(now) });
const daysFromNow = (at: Date) => (at.getTime() - Date.now()) / DAY_MS;

describe('#5 a new job gets an expiry date', () => {
  it(`posting sets it ${LIMITS.JOB_DEFAULT_LIFETIME_DAYS} days ahead`, async () => {
    const res = await as('employer').post('/api/employers/jobs').send(newJob);
    expect(res.status).toBe(201);
    const { expiry_date } = await jobRow(res.body.data.id);
    expect(daysFromNow(expiry_date!)).toBeGreaterThan(LIMITS.JOB_DEFAULT_LIFETIME_DAYS - 0.01);
    expect(daysFromNow(expiry_date!)).toBeLessThan(LIMITS.JOB_DEFAULT_LIFETIME_DAYS + 0.01);
  });
});

describe('#5 an expired job is out of the feed, search, recommendations and apply, even before the task runs', () => {
  it('public feed and worker search leave it out', async () => {
    const before = (await anonymous().get('/api/public/jobs')).body.data.map((j: { id: string }) => j.id);
    expect(before).toContain(IDS.J1);
    await expire(IDS.J1);
    expect((await anonymous().get('/api/public/jobs')).body.data.map((j: { id: string }) => j.id)).not.toContain(IDS.J1);
    expect((await anonymous().get('/api/workers/jobs/search?city=Pune')).body.data.map((j: { id: string }) => j.id)).not.toContain(IDS.J1);
  });

  it('recommendations leave it out, with and without filters', async () => {
    await db.deleteFrom('applications').where('job_id', '=', IDS.J1).execute();
    const ids = async (query = '') => (await as('worker').get(`/api/workers/jobs/recommended${query}`)).body.data.map((j: { id: string }) => j.id);
    expect([...(await ids()), ...(await ids('?city=Pune'))]).toContain(IDS.J1);
    await expire(IDS.J1);
    expect(await ids()).not.toContain(IDS.J1);
    expect(await ids('?city=Pune')).not.toContain(IDS.J1);
  });

  it('apply answers 409 JOB_NOT_OPEN', async () => {
    await db.deleteFrom('applications').where('job_id', '=', IDS.J1).execute();
    await expire(IDS.J1);
    const res = await as('worker').post(`/api/workers/jobs/${IDS.J1}/apply`).send({});
    expect([res.status, res.body.code]).toEqual([409, 'JOB_NOT_OPEN']);
  });
});

describe('#5 the daily expire-jobs task', () => {
  it('closes open jobs past expiry, closes their waiting applications and tells both sides', async () => {
    await expire(IDS.J1);
    const waiting = await db.selectFrom('applications').select(['id', 'worker_id']).where('job_id', '=', IDS.J1).where('status', 'in', ['pending', 'shortlisted']).execute();
    expect(waiting.length).toBeGreaterThan(0);

    await runExpiry();

    expect((await jobRow(IDS.J1)).status).toBe('closed');
    const after = await db.selectFrom('applications').select(['status', 'closed_reason']).where('id', 'in', waiting.map(a => a.id)).execute();
    for (const row of after) expect(row).toEqual({ status: 'rejected', closed_reason: 'job_closed' });
    const notices = await db.selectFrom('notification_outbox').select(['user_id', 'template', 'params']).where('template', 'in', ['job_expired', 'application_closed']).execute();
    expect(notices.filter(n => n.template === 'job_expired')).toEqual([{ user_id: IDS.E1, template: 'job_expired', params: { jobId: IDS.J1, jobTitle: expect.any(String) } }]);
    expect(notices.filter(n => n.template === 'application_closed').map(n => n.user_id).sort()).toEqual(waiting.map(a => a.worker_id).sort());
  });

  it('leaves jobs that have not expired, and a second run changes nothing', async () => {
    await expire(IDS.J1);
    await runExpiry();
    const outbox = (await db.selectFrom('notification_outbox').select('id').execute()).length;
    await runExpiry();
    expect((await db.selectFrom('notification_outbox').select('id').execute()).length).toBe(outbox);
    const stillOpen = await db.selectFrom('jobs').select('id').where('status', '=', 'open').execute();
    expect(stillOpen.length).toBeGreaterThan(0);
    for (const { id } of stillOpen) expect(daysFromNow((await jobRow(id)).expiry_date!)).toBeGreaterThan(0);
  });

  it('reopening an expired job gives it a fresh lifetime, so the next run does not close it again', async () => {
    await givePlan(IDS.E1);
    await expire(IDS.J1);
    await runExpiry();
    expect((await as('employer').put(`/api/employers/jobs/${IDS.J1}/reopen`)).status).toBe(200);
    const job = await jobRow(IDS.J1);
    expect(job.status).toBe('open');
    expect(daysFromNow(job.expiry_date!)).toBeGreaterThan(LIMITS.JOB_DEFAULT_LIFETIME_DAYS - 0.01);
    await runExpiry();
    expect((await jobRow(IDS.J1)).status).toBe('open');
  });
});
