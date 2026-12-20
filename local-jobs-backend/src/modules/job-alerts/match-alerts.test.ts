import { beforeEach, describe, expect, it } from 'vitest';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { addJob, addWorker } from '../../../test/helpers/matching';
import { fanOutJobAlerts, INSTANT_ALERT_DAILY_CAP, MATCH_ALERT_TOP } from './instant';

useSeededDatabase();

const JOB = 'ma-job';
const publish = async () => (await fanOutJobAlerts(db, JOB, new Date())).queued;
const alerted = async (): Promise<string[]> =>
  (await db.selectFrom('notification_outbox').select('user_id').where('template', '=', 'job_alert_instant').where('dedupe_key', '=', JOB).orderBy('user_id').execute()).map(r => r.user_id);

/** Workers with no alert preferences at all: the people the match path exists for. */
beforeEach(async () => {
  await db.deleteFrom('applications').execute();
  await db.deleteFrom('job_alert_preferences').execute();
  await db.updateTable('worker_profiles').set({ skills: [], preferred_job_types: [] }).execute();
});

describe('publish-time match alerts', () => {
  it('alerts a worker who scores 70 or more, with no subscription needed, and not one who scores below', async () => {
    await addJob(JOB, { required_skills: ['driving', 'licence', 'maps', 'night shift'] });
    await addWorker('ma-good', { skills: ['driving', 'licence', 'maps', 'night shift'] });
    // 17.5 + 0 + 20 + 15 + 10 + 5 = 67.5: a close match, shown in the feed but not worth a ping
    await addWorker('ma-close', { skills: ['driving', 'licence'], preferred_job_types: ['cook'] });
    expect(await publish()).toBe(1);
    expect(await alerted()).toEqual(['ma-good']);
    const [row] = await db.selectFrom('notification_outbox').select('params').where('user_id', '=', 'ma-good').execute();
    expect(row.params).toMatchObject({ jobId: JOB, jobTitle: `Job ${JOB}`, city: 'Pune', distanceKm: expect.any(Number) });
  });

  it('alerts only the top 20 by score, best first', async () => {
    await addJob(JOB);
    for (let i = 0; i < 22; i += 1) await addWorker(`ma-${String(i).padStart(2, '0')}`);
    // One worker is a notch worse than the rest, so the cut has to fall on score before id.
    await addWorker('ma-aa', { minimum_salary: 21000, skills: ['driving'] });
    expect(await publish()).toBe(MATCH_ALERT_TOP);
    const ids = await alerted();
    expect(ids).toHaveLength(MATCH_ALERT_TOP);
    expect(ids).not.toContain('ma-aa');
    expect(ids).toEqual(Array.from({ length: 20 }, (_, i) => `ma-${String(i).padStart(2, '0')}`));
  });

  it('leaves out workers who turned alerts off, or chose daily or weekly digests, or have filters of their own', async () => {
    await addJob(JOB);
    for (const id of ['ma-off', 'ma-daily', 'ma-weekly', 'ma-none']) await addWorker(id);
    await db.insertInto('job_alert_preferences').values([
      { worker_id: 'ma-off', is_active: false, frequency: 'instant' },
      { worker_id: 'ma-daily', is_active: true, frequency: 'daily' },
      { worker_id: 'ma-weekly', is_active: true, frequency: 'weekly' },
    ]).execute();
    await publish();
    expect(await alerted()).toEqual(['ma-none']);
  });

  it('does not alert a subscriber twice when the job is also a match for them', async () => {
    await addJob(JOB);
    await addWorker('ma-sub');
    await db.insertInto('job_alert_preferences').values({ worker_id: 'ma-sub', is_active: true, frequency: 'instant', cities: ['Pune'] }).execute();
    await addWorker('ma-plain');
    expect(await publish()).toBe(2);
    expect(await alerted()).toEqual(['ma-plain', 'ma-sub']);
    expect(await publish()).toBe(0);
    expect(await alerted()).toEqual(['ma-plain', 'ma-sub']);
  });

  it('respects the 5-a-day cap, shared with subscriber alerts', async () => {
    await addJob(JOB);
    await addWorker('ma-busy');
    await addWorker('ma-free');
    await db.insertInto('notification_outbox').values(
      Array.from({ length: INSTANT_ALERT_DAILY_CAP }, (_, i) => ({ user_id: 'ma-busy', template: 'job_alert_instant', dedupe_key: `earlier-${i}`, params: {} })),
    ).execute();
    expect(await publish()).toBe(1);
    expect(await alerted()).toEqual(['ma-free']);
  });

  it('skips workers who applied, banned workers and rejected profiles', async () => {
    await addJob(JOB);
    await addWorker('ma-applied');
    await db.insertInto('applications').values({ job_id: JOB, worker_id: 'ma-applied', status: 'pending' }).execute();
    await addWorker('ma-banned', {}, { is_active: false });
    await addWorker('ma-rejected', { verification_status: 'rejected' });
    await addWorker('ma-ok');
    await publish();
    expect(await alerted()).toEqual(['ma-ok']);
  });

  it('queues nothing for a job that is not open', async () => {
    await addJob(JOB, { status: 'draft' });
    await addWorker('ma-ok');
    expect(await publish()).toBe(0);
  });
});
