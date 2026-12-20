/**
 * #7: posting a job must not take a global lock or fan out alerts inside the request. The request records one
 * job_published task in the job's transaction; the worker fans out in batches.
 */
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { givePlan } from '../../../test/helpers/hire-loop';
import { drainTasks } from '../../../test/helpers/tasks';
import { FAN_OUT_BATCH, fanOutJobAlerts } from './instant';

useSeededDatabase();

const newJob = { title: 'Tempo Driver', description: 'Drive', job_type: 'driver', employment_type: 'full-time', city: 'Pune' };
const subscribe = (workerId: string) =>
  db
    .updateTable('job_alert_preferences')
    .set({ frequency: 'instant', is_active: true, categories: [], cities: ['Pune'], employment_types: [], min_salary: null })
    .where('worker_id', '=', workerId)
    .execute();
const alerts = (jobId: string) =>
  db.selectFrom('notification_outbox').select('user_id').where('template', '=', 'job_alert_instant').where('dedupe_key', '=', jobId).execute();
const tasks = () => db.selectFrom('background_tasks').select(['kind', 'payload', 'processed_at']).orderBy('created_at').execute();

/** `count` instant subscribers in Pune with no skills listed, so every Pune driver job matches them. */
async function manySubscribers(count: number): Promise<void> {
  const ids = Array.from({ length: count }, (_, i) => `fan-w-${String(i).padStart(4, '0')}`);
  await db
    .insertInto('users')
    .values(ids.map((id, i) => ({ id, phone: `96${String(i).padStart(8, '0')}`, role: 'worker', is_active: true, is_verified: true, language: 'en' })))
    .execute();
  await db.insertInto('worker_profiles').values(ids.map(id => ({ user_id: id, full_name: id, city: 'Pune', skills: [] }))).execute();
  await db.insertInto('job_alert_preferences').values(ids.map(id => ({ worker_id: id, frequency: 'instant', is_active: true, cities: ['Pune'] }))).execute();
}

describe('#7 posting a job does no fan-out in the request', () => {
  it('is not held up by a lock another publisher holds', async () => {
    await subscribe(IDS.W1);
    const outcome = await db.connection().execute(async conn => {
      // The lock the old request path took for every post, held here as a slow concurrent publisher would.
      await sql`select pg_advisory_lock(hashtextextended('match_alerts', 0))`.execute(conn);
      try {
        const post = as('employer').post('/api/employers/jobs').send(newJob).then(res => res.status);
        const timeout = new Promise<'blocked'>(resolve => setTimeout(() => resolve('blocked'), 3000));
        return await Promise.race([post, timeout]);
      } finally {
        await sql`select pg_advisory_unlock(hashtextextended('match_alerts', 0))`.execute(conn);
      }
    });
    expect(outcome).toBe(201);
  });

  it('records one job_published task with the job and queues no alert until the worker runs it', async () => {
    await subscribe(IDS.W1);
    const res = await as('employer').post('/api/employers/jobs').send(newJob);
    expect(res.status).toBe(201);
    const jobId = res.body.data.id as string;
    expect(await tasks()).toEqual([{ kind: 'job_published', payload: { jobId }, processed_at: null }]);
    expect(await alerts(jobId)).toEqual([]);

    expect(await drainTasks()).toBe(1);
    expect(await alerts(jobId)).toEqual([{ user_id: IDS.W1 }]);
    expect((await tasks())[0].processed_at).toBeInstanceOf(Date);
  });

  it('a reopened job is published again: a second task, which alerts only workers not alerted before', async () => {
    await givePlan(IDS.E1);
    await subscribe(IDS.W1);
    const jobId = (await as('employer').post('/api/employers/jobs').send(newJob)).body.data.id as string;
    await drainTasks();
    await as('employer').put(`/api/employers/jobs/${jobId}/close`);
    await subscribe(IDS.W2);
    await db.updateTable('worker_profiles').set({ skills: [] }).where('user_id', '=', IDS.W2).execute();

    expect((await as('employer').put(`/api/employers/jobs/${jobId}/reopen`)).status).toBe(200);
    expect((await tasks()).map(t => t.kind)).toEqual(['job_published', 'job_published']);
    await drainTasks();
    expect((await alerts(jobId)).map(a => a.user_id).sort()).toEqual([IDS.W1, IDS.W2].sort());
  });
});

describe('#7 the worker fans out in batches', () => {
  const JOB = 'fan-job';
  const addJob = () =>
    db
      .insertInto('jobs')
      .values({ id: JOB, employer_id: IDS.E1, title: 'Loader', description: 'Load', job_type: 'driver', employment_type: 'full-time', location: 'x', city: 'Pune', status: 'open' })
      .execute();

  it(`alerts every subscriber, ${FAN_OUT_BATCH} per transaction`, async () => {
    await manySubscribers(FAN_OUT_BATCH + 5);
    await addJob();
    expect(await fanOutJobAlerts(db, JOB, new Date())).toMatchObject({ queued: FAN_OUT_BATCH + 5, result: 'done' });
    expect(await alerts(JOB)).toHaveLength(FAN_OUT_BATCH + 5);
  });

  it('stops after its time slice and carries on where the committed batch ended', async () => {
    await manySubscribers(FAN_OUT_BATCH + 5);
    await addJob();
    let tick = 0;
    // Each clock read is 25 s after the last, so the slice ends after the first batch.
    const clock = () => (tick += 25_000);
    expect(await fanOutJobAlerts(db, JOB, new Date(), clock)).toEqual({ queued: FAN_OUT_BATCH, result: 'continue' });
    expect(await fanOutJobAlerts(db, JOB, new Date())).toMatchObject({ queued: 5, result: 'done' });
    expect(await alerts(JOB)).toHaveLength(FAN_OUT_BATCH + 5);
  });

  it('does nothing for a job that is no longer open by the time the task runs', async () => {
    await subscribe(IDS.W1);
    await addJob();
    await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', JOB).execute();
    expect(await fanOutJobAlerts(db, JOB, new Date())).toEqual({ queued: 0, result: 'done' });
  });
});
