import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../platform/db/db';
import { logger } from '../platform/logger';
import { useSeededDatabase } from '../../test/helpers/db-test';
import { IDS } from '../../test/helpers/fixtures';
import { givePlan, insertInterview, insertJob } from '../../test/helpers/hire-loop';
import digest from './job-alert-digest.job';
import reminders from './interview-reminders.job';
import prompts from './review-prompts.job';
import { istDate } from '../domain/ist';
import { quarterHour } from './period-keys';
import type { JobDefinition } from './types';

useSeededDatabase();

const NOW = new Date('2026-12-21T04:00:00Z'); // 09:30 IST, a Monday
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const run = (job: JobDefinition, now = NOW) => job.run({ db, log: logger, now, periodKey: job.period(now) });
const outbox = (template: string) =>
  db.selectFrom('notification_outbox').select(['user_id', 'params', 'dedupe_key']).where('template', '=', template).orderBy('user_id').execute();

const I1 = '55555555-5555-4555-8555-555555555555';
const I2 = '66666666-6666-4666-8666-666666666666';

describe('period keys', () => {
  it('a daily job’s period is the IST day, which starts at 18:30 UTC', () => {
    expect(istDate(new Date('2026-12-20T18:29:00Z'))).toBe('2026-12-20');
    expect(istDate(new Date('2026-12-20T18:30:00Z'))).toBe('2026-12-21');
  });

  it('a frequent job’s period is the 15-minute slot', () => {
    expect(quarterHour(new Date('2026-12-21T04:14:59Z'))).toBe('2026-12-21T04:00');
    expect(quarterHour(new Date('2026-12-21T04:15:00Z'))).toBe('2026-12-21T04:15');
  });
});

describe('interview-reminders', () => {
  beforeEach(async () => {
    await db.deleteFrom('scheduled_interviews').where('id', '=', IDS.I1).execute();
  });

  it('sends the 24 hour reminder to both sides when the slot is 22 to 24 hours away', async () => {
    await insertInterview(I1, hours(23));
    await run(reminders);
    const rows = await outbox('interview_reminder_24h');
    expect(rows.map(r => r.user_id).sort()).toEqual([IDS.E1, IDS.W1]);
    expect(rows[0].params).toMatchObject({ interviewId: I1, jobTitle: 'Delivery Driver', scheduledAt: hours(23).toISOString() });
    expect(await outbox('interview_reminder_2h')).toEqual([]);
  });

  it('sends the 2 hour reminder inside the last two hours', async () => {
    await insertInterview(I1, hours(1.5));
    await run(reminders);
    expect(await outbox('interview_reminder_2h')).toHaveLength(2);
    expect(await outbox('interview_reminder_24h')).toEqual([]);
  });

  it('is deduplicated by interview id however often the windows are scanned', async () => {
    await insertInterview(I1, hours(23));
    await run(reminders);
    await run(reminders, new Date(NOW.getTime() + 15 * 60_000));
    await run(reminders, new Date(NOW.getTime() + 30 * 60_000));
    expect(await outbox('interview_reminder_24h')).toHaveLength(2);
  });

  it('skips interviews that are far off, past, cancelled or declined', async () => {
    await insertInterview(I1, hours(30));
    await insertInterview(I2, hours(1));
    await db.updateTable('scheduled_interviews').set({ worker_response: 'declined' }).where('id', '=', I2).execute();
    await insertInterview('77777777-7777-4777-8777-777777777777', hours(-1));
    await run(reminders);
    expect(await outbox('interview_reminder_2h')).toEqual([]);
    expect(await outbox('interview_reminder_24h')).toEqual([]);
  });
});

describe('review-prompts', () => {
  const hireOn = (daysAgo: number) =>
    db.updateTable('applications').set({ status: 'hired', hired_at: new Date(NOW.getTime() - daysAgo * 86_400_000) }).where('id', '=', IDS.APP1).execute();

  it('asks both sides seven days after the hire, once', async () => {
    await hireOn(7.5);
    await run(prompts);
    await run(prompts, new Date(NOW.getTime() + 3_600_000));
    const rows = await outbox('review_prompt');
    expect(rows.map(r => r.user_id).sort()).toEqual([IDS.E1, IDS.W1]);
    expect(rows[0].params).toEqual({ applicationId: IDS.APP1, jobId: IDS.J1, jobTitle: 'Delivery Driver' });
  });

  it('waits until day seven, gives up after a month, and skips a side that already reviewed', async () => {
    await hireOn(3);
    await run(prompts);
    expect(await outbox('review_prompt')).toEqual([]);
    await hireOn(40);
    await run(prompts);
    expect(await outbox('review_prompt')).toEqual([]);
    await hireOn(8);
    await db.insertInto('reviews').values({ reviewer_id: IDS.W1, reviewee_id: IDS.E1, job_id: IDS.J1, application_id: IDS.APP1, rating: 5, review_type: 'worker_to_employer' }).execute();
    await run(prompts);
    expect((await outbox('review_prompt')).map(r => r.user_id)).toEqual([IDS.E1]);
  });
});

describe('job-alert-digest', () => {
  const fresh = { created_at: hours(-2) };

  // The seeded jobs were created "now" in real time; push them out of every digest window.
  beforeEach(async () => {
    await db.updateTable('jobs').set({ created_at: hours(-300) }).execute();
  });

  it('sends one digest per worker with matches, counting only new jobs in their cities', async () => {
    await givePlan(IDS.E1);
    await insertJob('new-pune-1', 'Pune', fresh);
    await insertJob('new-pune-2', 'Pune', fresh);
    await insertJob('old-pune', 'Pune', { created_at: hours(-48) });
    await run(digest);
    expect(await outbox('job_alert_digest')).toEqual([{ user_id: IDS.W1, params: { count: 2, city: 'Pune' }, dedupe_key: '2026-12-21' }]);
  });

  it('sends nothing to workers without matches, with alerts off, or on another frequency', async () => {
    await db.updateTable('job_alert_preferences').set({ is_active: false }).where('worker_id', '=', IDS.W1).execute();
    await db.updateTable('job_alert_preferences').set({ frequency: 'instant' }).where('worker_id', '=', IDS.W2).execute();
    await run(digest);
    expect(await outbox('job_alert_digest')).toEqual([]);
  });

  it('weekly subscribers get theirs on Mondays only', async () => {
    await db.updateTable('job_alert_preferences').set({ frequency: 'weekly' }).where('worker_id', '=', IDS.W1).execute();
    await db.updateTable('job_alert_preferences').set({ is_active: false }).where('worker_id', '=', IDS.W2).execute();
    await insertJob('old-pune', 'Pune', { created_at: hours(-72) });
    await run(digest, NOW);
    expect((await outbox('job_alert_digest')).map(r => r.user_id)).toEqual([IDS.W1]);
    await db.deleteFrom('notification_outbox').execute();
    await run(digest, new Date('2026-12-22T04:00:00Z'));
    expect(await outbox('job_alert_digest')).toEqual([]);
  });

  it('a rerun for the same day adds nothing', async () => {
    await insertJob('new-pune-1', 'Pune', fresh);
    await run(digest);
    await run(digest);
    expect(await outbox('job_alert_digest')).toHaveLength(1);
  });
});
