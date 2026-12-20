import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

describe('job alert preferences', () => {
  it('saves is_active and frequency without clearing the other preferences', async () => {
    const saved = await as('worker').put('/api/job-alerts/preferences').send({ is_active: false, frequency: 'weekly' });
    expect(saved.status).toBe(200);
    const res = await as('worker').get('/api/job-alerts/preferences');
    expect(res.body.data).toMatchObject({ is_active: false, frequency: 'weekly', cities: ['Pune'] });
  });

  it('refuses a check while alerts are paused', async () => {
    await as('worker').put('/api/job-alerts/preferences').send({ is_active: false });
    const res = await as('worker').post('/api/job-alerts/check');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/job-alerts/check', () => {
  it('queues the catalog alert in the worker’s language, once per job', async () => {
    const first = await as('worker').post('/api/job-alerts/check');
    expect(first.status).toBe(200);
    expect(first.body.data.matching_jobs.length).toBeGreaterThan(0);
    const rows = () => db.selectFrom('notification_outbox').select(['template', 'dedupe_key']).where('user_id', '=', IDS.W1).execute();
    const queued = await rows();
    expect(queued.length).toBeGreaterThan(0);
    expect(queued.every(r => r.template === 'job_alert_instant')).toBe(true);
    await as('worker').post('/api/job-alerts/check');
    expect(await rows()).toHaveLength(queued.length);
    expect(await db.selectFrom('notification_outbox').select('id').where('template', '=', 'generic_notice').execute()).toEqual([]);
  });
});
