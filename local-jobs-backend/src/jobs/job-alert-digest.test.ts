/**
 * m4 (wave 4 audit): the nightly digest is set-based. It used to run one match query and one insert
 * per subscriber; now each frequency is one statement, however many workers have alerts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../platform/db/db';
import { logger } from '../platform/logger';
import { useSeededDatabase } from '../../test/helpers/db-test';
import { IDS } from '../../test/helpers/fixtures';
import { givePlan, insertJob } from '../../test/helpers/hire-loop';
import digest from './job-alert-digest.job';

useSeededDatabase();

const NOW = new Date('2026-12-21T04:00:00Z'); // 09:30 IST, a Monday
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const run = () => digest.run({ db, log: logger, now: NOW, periodKey: digest.period(NOW) });
const SUBSCRIBERS = 40;

beforeEach(async () => {
  await db.updateTable('jobs').set({ created_at: hours(-300) }).execute();
  await givePlan(IDS.E1);
  const ids = Array.from({ length: SUBSCRIBERS }, (_, i) => `digest-worker-${i}`);
  await db.insertInto('users').values(ids.map((id, i) => ({ id, phone: `98${String(i).padStart(8, '0')}`, role: 'worker' }))).execute();
  await db
    .insertInto('job_alert_preferences')
    .values(ids.map((worker_id, i) => ({ worker_id, categories: [], cities: [i % 2 ? 'Pune' : 'Nagpur'], employment_types: [], is_active: true, frequency: 'daily' })))
    .execute();
});

describe('job-alert-digest is set-based (m4)', () => {
  it('runs a fixed number of statements however many workers subscribe', async () => {
    await insertJob('new-pune', 'Pune', { created_at: hours(-2) });
    const execute = vi.spyOn(db.getExecutor(), 'executeQuery');
    await run();
    const statements = execute.mock.calls.length;
    execute.mockRestore();
    // Monday: daily, instant and weekly, one statement each.
    expect(statements).toBeLessThanOrEqual(3);
    const sent = await db.selectFrom('notification_outbox').select(['user_id', 'params']).where('template', '=', 'job_alert_digest').execute();
    // The seeded W1 (Pune) and the 20 Pune subscribers; Nagpur and Mumbai have no new job.
    expect(sent).toHaveLength(SUBSCRIBERS / 2 + 1);
    expect(sent[0]?.params).toEqual({ count: 1, city: 'Pune' });
  });
});
