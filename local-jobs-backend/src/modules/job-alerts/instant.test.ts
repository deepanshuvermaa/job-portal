import { describe, expect, it } from 'vitest';
import { inTransaction } from '../../platform/db/db';
import { dispatchDue } from '../../platform/notify/dispatch';
import { logger } from '../../platform/logger';
import digest from '../../jobs/job-alert-digest.job';
import * as jobsRepo from '../jobs/repository';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { givePlan } from '../../../test/helpers/hire-loop';
import { drainTasks } from '../../../test/helpers/tasks';
import { fanOutJobAlerts, INSTANT_ALERT_DAILY_CAP, onJobPublished } from './instant';

useSeededDatabase();

/** Open job near Pune for W1, who is an instant subscriber in Pune. J1 is open, so a fresh one is made to publish. */
const JOB = 'job-instant-1';
const PUNE = { latitude: 18.5204, longitude: 73.8567 };

async function openJob(extra: Record<string, unknown> = {}): Promise<void> {
  await db
    .insertInto('jobs')
    .values({
      id: JOB, employer_id: IDS.E1, title: 'Tempo Driver', description: 'Drive', job_type: 'driver', employment_type: 'full-time',
      location: 'Hinjewadi', city: 'Pune', state: 'Maharashtra', salary_min: 15000, salary_max: 20000, salary_type: 'monthly',
      required_skills: ['driving'], status: 'open', approved_at: new Date(), ...extra,
    })
    .execute();
}

const subscribe = (workerId: string, prefs: Record<string, unknown> = {}) =>
  db
    .updateTable('job_alert_preferences')
    .set({ frequency: 'instant', is_active: true, categories: [], cities: [], employment_types: [], min_salary: null, ...prefs })
    .where('worker_id', '=', workerId)
    .execute();

/** What the worker's job_published task does for the job; returns how many alerts it queued. */
const fanOut = async (id: string) => (await fanOutJobAlerts(db, id, new Date())).queued;
const publish = () => fanOut(JOB);
const alertsFor = (userId: string) =>
  db.selectFrom('notification_outbox').select(['params', 'dedupe_key', 'status']).where('user_id', '=', userId).where('template', '=', 'job_alert_instant').execute();

describe('instant job alerts: who is alerted', () => {
  it('alerts an instant subscriber whose alert city matches, with the job in the parameters', async () => {
    await subscribe(IDS.W1, { cities: ['pune '] });
    await openJob();

    expect(await publish()).toBe(1);

    expect(await alertsFor(IDS.W1)).toEqual([{ params: { jobId: JOB, jobTitle: 'Tempo Driver', city: 'Pune', distanceKm: expect.any(Number) }, dedupe_key: JOB, status: 'pending' }]);
    expect(await alertsFor(IDS.W2)).toEqual([]);
  });

  it('leaves out daily and weekly subscribers, paused alerts and other cities', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'], frequency: 'daily' });
    await subscribe(IDS.W2, { cities: ['Mumbai'] });
    await openJob();
    expect(await publish()).toBe(0);
    await subscribe(IDS.W1, { cities: ['Pune'], is_active: false });
    expect(await publish()).toBe(0);
  });

  it('matches by distance from the worker when no alert city is set, using the W2-C geo', async () => {
    await subscribe(IDS.W1);
    await db.updateTable('worker_profiles').set({ ...PUNE }).where('user_id', '=', IDS.W1).execute();
    await openJob();
    // The city trigger placed the job in central Pune; move it to Pimpri, about 10 km away.
    await db.updateTable('jobs').set({ latitude: 18.6298, longitude: 73.7997 }).where('id', '=', JOB).execute();
    expect(await publish()).toBe(1);
    const [alert] = await alertsFor(IDS.W1);
    expect((alert.params as { distanceKm: number }).distanceKm).toBeGreaterThan(8);
    expect((alert.params as { distanceKm: number }).distanceKm).toBeLessThan(15);
  });

  it('does not match a job beyond the radius, or one in another city for a worker with no alert city', async () => {
    await subscribe(IDS.W1);
    await db.updateTable('worker_profiles').set({ ...PUNE }).where('user_id', '=', IDS.W1).execute();
    await openJob({ city: 'Mumbai', latitude: 19.076, longitude: 72.8777 });
    expect(await publish()).toBe(0);
  });

  it('falls back to the profile city when the worker has no location and no alert city', async () => {
    await subscribe(IDS.W1);
    await db.updateTable('worker_profiles').set({ latitude: null, longitude: null }).where('user_id', '=', IDS.W1).execute();
    await openJob({ latitude: null, longitude: null });
    expect(await publish()).toBe(1);
    expect((await alertsFor(IDS.W1))[0].params).toMatchObject({ distanceKm: null });
  });

  it('requires a skill in common when both sides list skills, ignoring case', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await openJob({ required_skills: ['Welding'] });
    expect(await publish()).toBe(0);
    await db.updateTable('jobs').set({ required_skills: ['Welding', 'DRIVING'] }).where('id', '=', JOB).execute();
    expect(await publish()).toBe(1);
  });

  it('does not filter on skills when the worker lists none or the job needs none', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await db.updateTable('worker_profiles').set({ skills: [] }).where('user_id', '=', IDS.W1).execute();
    await openJob({ required_skills: ['Welding'] });
    expect(await publish()).toBe(1);
  });

  it('applies category, employment type and minimum salary like the digest does', async () => {
    await openJob();
    await subscribe(IDS.W1, { cities: ['Pune'], categories: ['cook'] });
    expect(await publish()).toBe(0);
    await subscribe(IDS.W1, { cities: ['Pune'], employment_types: ['part-time'] });
    expect(await publish()).toBe(0);
    await subscribe(IDS.W1, { cities: ['Pune'], min_salary: 16000 });
    expect(await publish()).toBe(0);
    await subscribe(IDS.W1, { cities: ['Pune'], categories: ['driver'], employment_types: ['full-time'], min_salary: 15000 });
    expect(await publish()).toBe(1);
  });

  it('skips workers who already applied', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await openJob();
    await db.insertInto('applications').values({ id: 'app-instant', job_id: JOB, worker_id: IDS.W1, status: 'pending' }).execute();
    expect(await publish()).toBe(0);
  });

  it('skips banned and deleted accounts', async () => {
    const inactive = [IDS.BANNED, IDS.DELETED];
    await db.insertInto('job_alert_preferences').values(inactive.map(worker_id => ({ worker_id, frequency: 'instant', cities: ['Pune'] }))).execute();
    await openJob();
    expect(await publish()).toBe(0);
  });

  it('queues nothing for a job that is not open', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await openJob({ status: 'draft' });
    expect(await publish()).toBe(0);
  });
});

describe('instant job alerts: one per job, five per day', () => {
  it('alerts a worker once per job however often the hook runs', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await openJob();
    expect(await publish()).toBe(1);
    expect(await publish()).toBe(0);
    expect(await alertsFor(IDS.W1)).toHaveLength(1);
  });

  const alreadyAlerted = (count: number, createdAt: Date = new Date()) =>
    db
      .insertInto('notification_outbox')
      .values(Array.from({ length: count }, (_, i) => ({ user_id: IDS.W1, template: 'job_alert_instant', params: {}, dedupe_key: `old-${i}-${createdAt.getTime()}`, created_at: createdAt })))
      .execute();

  it('stops at five instant alerts in an IST day', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await openJob();
    await alreadyAlerted(INSTANT_ALERT_DAILY_CAP);
    expect(await publish()).toBe(0);
  });

  it('allows the fifth alert but not the sixth', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await openJob();
    await alreadyAlerted(INSTANT_ALERT_DAILY_CAP - 1);
    expect(await publish()).toBe(1);
    await db.insertInto('jobs').values({ id: 'job-instant-2', employer_id: IDS.E1, title: 'Cook', description: 'Cook', job_type: 'driver', employment_type: 'full-time', location: 'x', city: 'Pune', status: 'open' }).execute();
    expect(await fanOut('job-instant-2')).toBe(0);
  });

  it('counts only today: yesterday’s alerts do not use up the cap', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await openJob();
    await alreadyAlerted(INSTANT_ALERT_DAILY_CAP, new Date(Date.now() - 2 * 86_400_000));
    expect(await publish()).toBe(1);
  });

  it('keeps the cap when two jobs are published at once', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await alreadyAlerted(INSTANT_ALERT_DAILY_CAP - 1);
    const ids = ['job-race-1', 'job-race-2', 'job-race-3'];
    for (const id of ids) {
      await db.insertInto('jobs').values({ id, employer_id: IDS.E1, title: id, description: id, job_type: 'driver', employment_type: 'full-time', location: 'x', city: 'Pune', status: 'open' }).execute();
    }
    const results = await Promise.all(ids.map(id => fanOut(id)));
    expect(results.reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('its task is rolled back with the transaction that publishes the job', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await openJob();
    await inTransaction(async trx => {
      await onJobPublished(trx, { id: JOB });
      throw new Error('publish failed');
    }).catch(() => undefined);
    expect(await db.selectFrom('background_tasks').select('id').execute()).toEqual([]);
    await drainTasks();
    expect(await alertsFor(IDS.W1)).toHaveLength(0);
  });
});

describe('both publish paths call the hook, and the employer gets catalog notices', () => {
  const templatesFor = (userId: string) => db.selectFrom('notification_outbox').select(['template', 'params']).where('user_id', '=', userId).orderBy('created_at').execute();

  it('admin approval alerts subscribers and tells the employer in the same commit', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    const res = await as('admin').put(`/api/admin/jobs/${IDS.J2}/approve`);
    expect(res.status).toBe(200);
    await drainTasks();
    expect(await alertsFor(IDS.W1)).toMatchObject([{ params: { jobId: IDS.J2, jobTitle: 'Warehouse Helper' } }]);
    expect(await templatesFor(IDS.E1)).toEqual([{ template: 'job_approved', params: { jobId: IDS.J2, jobTitle: 'Warehouse Helper' } }]);
  });

  it('a second approval is refused and queues nothing more', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await as('admin').put(`/api/admin/jobs/${IDS.J2}/approve`);
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J2}/approve`)).status).toBe(409);
    await drainTasks();
    expect(await alertsFor(IDS.W1)).toHaveLength(1);
  });

  it('bulk approval from the flagged-jobs queue does the same', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    const res = await as('admin').post('/api/admin/queues/flagged_jobs/decisions').send({ decision: 'approve', ids: [IDS.J2] });
    expect(res.body.data.decided).toEqual([IDS.J2]);
    await drainTasks();
    expect(await alertsFor(IDS.W1)).toHaveLength(1);
    expect(await templatesFor(IDS.E1)).toMatchObject([{ template: 'job_approved' }]);
  });

  it('an employer with auto-approval publishes straight to the subscribers', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await db.updateTable('employer_profiles').set({ auto_approve_jobs: true }).where('user_id', '=', IDS.E1).execute();
    const res = await as('employer').post('/api/employers/jobs').send({ title: 'Cook', description: 'Cook meals', job_type: 'driver', employment_type: 'full-time', city: 'Pune' });
    expect(res.body.data.status).toBe('open');
    await drainTasks();
    expect(await alertsFor(IDS.W1)).toMatchObject([{ params: { jobId: res.body.data.id, jobTitle: 'Cook' } }]);
  });

  it('a new employer’s job is live at once, so it alerts the subscribers', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await as('employer').post('/api/employers/jobs').send({ title: 'Cook', description: 'Cook meals', job_type: 'driver', employment_type: 'full-time', city: 'Pune' });
    await drainTasks();
    expect(await alertsFor(IDS.W1)).toMatchObject([{ params: { jobTitle: 'Cook' } }]);
  });

  it('rejection tells the employer, with the reason code and the note', async () => {
    await db.insertInto('jobs').values({ id: 'job-draft-2', employer_id: IDS.E1, title: 'Cleaner', description: 'Clean', job_type: 'cleaner', employment_type: 'full-time', location: 'x', city: 'Pune', status: 'draft' }).execute();
    await as('admin').put(`/api/admin/jobs/${IDS.J2}/reject`).send({ reason_code: 'duplicate' });
    await as('admin').post('/api/admin/queues/flagged_jobs/decisions').send({ decision: 'reject', ids: ['job-draft-2'], reason: 'Asks for a fee' });
    expect(await templatesFor(IDS.E1)).toEqual([
      { template: 'job_rejected', params: { jobId: IDS.J2, jobTitle: 'Warehouse Helper', reason: null, reasonCode: 'duplicate' } },
      { template: 'job_rejected', params: { jobId: 'job-draft-2', jobTitle: 'Cleaner', reason: 'Asks for a fee', reasonCode: 'policy_violation' } },
    ]);
  });

  it('delivers the employer notice as an in-app row in the employer’s language', async () => {
    await db.updateTable('users').set({ language: 'hi' }).where('id', '=', IDS.E1).execute();
    await as('admin').put(`/api/admin/jobs/${IDS.J2}/approve`);
    await dispatchDue({ db, notifiers: [], now: new Date(), log: logger, only: ['job_approved'] });
    const note = await db.selectFrom('notifications').select(['type', 'title', 'link']).where('user_id', '=', IDS.E1).where('id', '<>', IDS.N2).executeTakeFirstOrThrow();
    expect(note).toEqual({ type: 'job_approved', title: 'आपकी नौकरी अब दिख रही है', link: `/employer/jobs/${IDS.J2}/applications` });
  });
});

const puneJob = (id: string) => ({
  id, employer_id: IDS.E1, title: id, description: id, job_type: 'driver', employment_type: 'full-time', location: 'x', city: 'Pune', status: 'open',
});

describe('alerts commit with the job that publishes', () => {
  it('auto-publish records its job_published task in the insert’s own transaction', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    const job = await jobsRepo.insert(puneJob('job-atomic'), onJobPublished);
    expect(job.id).toBe('job-atomic');
    expect(await db.selectFrom('background_tasks').select(['kind', 'payload']).execute()).toEqual([{ kind: 'job_published', payload: { jobId: 'job-atomic' } }]);
    await drainTasks();
    expect(await alertsFor(IDS.W1)).toMatchObject([{ params: { jobId: 'job-atomic' } }]);
  });

  it('a failure after the insert leaves neither the job nor any alert', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await expect(
      jobsRepo.insert(puneJob('job-atomic'), async (trx, created) => {
        await onJobPublished(trx, created);
        throw new Error('afterWrite failed');
      }),
    ).rejects.toThrow('afterWrite failed');
    expect(await db.selectFrom('jobs').select('id').where('id', '=', 'job-atomic').execute()).toEqual([]);
    await drainTasks();
    expect(await alertsFor(IDS.W1)).toEqual([]);
  });

  it('reopening alerts only subscribers who were not already alerted to that job', async () => {
    await givePlan(IDS.E1);
    await db.deleteFrom('applications').where('job_id', '=', IDS.J4).execute();
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await subscribe(IDS.W2, { cities: ['Pune'] });
    await db.updateTable('worker_profiles').set({ skills: [] }).where('user_id', '=', IDS.W2).execute();
    await db.insertInto('notification_outbox').values({ user_id: IDS.W1, template: 'job_alert_instant', params: {}, dedupe_key: IDS.J4 }).execute();

    expect((await as('employer').put(`/api/employers/jobs/${IDS.J4}/reopen`)).status).toBe(200);
    await drainTasks();

    expect(await alertsFor(IDS.W1)).toHaveLength(1);
    expect(await alertsFor(IDS.W2)).toMatchObject([{ params: { jobId: IDS.J4 } }]);
  });
});

describe('the daily digest covers what the cap held back', () => {
  const NOW = new Date();
  const runDigest = () => digest.run({ db, log: logger, now: NOW, periodKey: digest.period(NOW) });
  const digests = () => db.selectFrom('notification_outbox').select(['user_id', 'params']).where('template', '=', 'job_alert_digest').execute();

  async function sixJobs(alertedInstantly: number): Promise<void> {
    await db.updateTable('jobs').set({ created_at: new Date(NOW.getTime() - 10 * 86_400_000) }).execute();
    const ids = Array.from({ length: 6 }, (_, i) => `job-digest-${i}`);
    await db.insertInto('jobs').values(ids.map(puneJob)).execute();
    await db.insertInto('notification_outbox').values(ids.slice(0, alertedInstantly).map(id => ({ user_id: IDS.W1, template: 'job_alert_instant', params: {}, dedupe_key: id }))).execute();
  }

  it('gives an instant subscriber only the matches they were not alerted to', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await sixJobs(5);
    await runDigest();
    expect(await digests()).toEqual([{ user_id: IDS.W1, params: { count: 1, city: 'Pune' } }]);
  });

  it('sends nothing when every match was already sent instantly', async () => {
    await subscribe(IDS.W1, { cities: ['Pune'] });
    await sixJobs(6);
    await runDigest();
    expect(await digests()).toEqual([]);
  });
});
