import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

describe('reports', () => {
  it('records a report with a canonical reason and pending status', async () => {
    const res = await as('worker').post('/api/reports').send({ reported_user_id: IDS.E2, reason: 'fraud', description: 'Asked for a fee', status: 'resolved' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ reason: 'fraud', status: 'pending' });
  });

  it('rejects self-reports, unknown reasons and reports without a target', async () => {
    expect((await as('worker').post('/api/reports').send({ reported_user_id: IDS.W1, reason: 'spam', description: 'Spamming me daily' })).status).toBe(400);
    expect((await as('worker').post('/api/reports').send({ reported_job_id: IDS.J3, reason: 'other_reason', description: 'Something wrong here' })).status).toBe(400);
    expect((await as('worker').post('/api/reports').send({ reason: 'spam', description: 'Spamming me daily' })).status).toBe(400);
  });
});

describe('repeat and flood protection (W-06, A-12)', () => {
  const report = (body: object = { reported_job_id: IDS.J1, reason: 'fraud', description: 'Asked me for a fee' }) => as('worker').post('/api/reports').send(body);
  const count = async () => (await db.selectFrom('reports').select(eb => eb.fn.countAll<number>().as('n')).where('reporter_id', '=', IDS.W1).executeTakeFirstOrThrow()).n;

  it('answers a repeat of an open report with the first one, not a new row', async () => {
    const first = await report();
    expect([first.status, first.body.data.already_reported]).toEqual([201, false]);
    const again = await report();
    expect([again.status, again.body.data.already_reported, again.body.data.id]).toEqual([200, true, first.body.data.id]);
    expect((await report()).body.data.id).toBe(first.body.data.id);
    expect(await count()).toBe(2);
  });

  it('merges a double tap sent at the same moment', async () => {
    const results = await Promise.all([report(), report(), report()]);
    expect(results.map(r => r.status).sort()).toEqual([200, 200, 201]);
    expect(await count()).toBe(2);
  });

  it('treats a different target as a new report, and a closed report as finished business', async () => {
    await report();
    expect((await report({ reported_job_id: IDS.J5, reason: 'fraud', description: 'Asked me for a fee' })).status).toBe(201);
    await db.updateTable('reports').set({ status: 'dismissed' }).where('reporter_id', '=', IDS.W1).execute();
    expect((await report()).status).toBe(201);
  });

  it('allows 10 reports a day and says when to come back', async () => {
    await db
      .insertInto('reports')
      .values(Array.from({ length: 8 }, () => ({ reporter_id: IDS.W1, reported_user_id: IDS.E2, reason: 'spam', description: 'x', status: 'dismissed' })))
      .execute();
    expect((await report()).status).toBe(201);
    const blocked = await report({ reported_job_id: IDS.J5, reason: 'fraud', description: 'Asked me for a fee' });
    expect([blocked.status, blocked.body.code]).toEqual([429, 'RATE_LIMITED']);
    await db.updateTable('reports').set({ created_at: new Date(Date.now() - 2 * 86_400_000) }).where('reporter_id', '=', IDS.W1).execute();
    expect((await report({ reported_job_id: IDS.J5, reason: 'fraud', description: 'Asked me for a fee' })).status).toBe(201);
  });

  it('wants a real description, when one is given', async () => {
    const short = await report({ reported_job_id: IDS.J1, reason: 'fraud', description: 'ab' });
    expect(short.status).toBe(400);
    expect(JSON.stringify(short.body)).toContain('at least 10 characters');
    expect((await report({ reported_job_id: IDS.J1, reason: 'fraud' })).status).toBe(201);
  });
});
