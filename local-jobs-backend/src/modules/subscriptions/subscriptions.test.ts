import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const activeSubscriptions = (employerId: string) =>
  db.selectFrom('subscriptions').select(['plan', 'status']).where('employer_id', '=', employerId).where('status', '=', 'active').execute();
const balanceOf = async (employerId: string) =>
  (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', employerId).executeTakeFirstOrThrow()).credits_remaining;

describe('POST /api/subscriptions/subscribe (A2)', () => {
  it('activates the free plan and grants its credits once per month', async () => {
    expect((await as('employer').post('/api/subscriptions/subscribe').send({ plan: 'free' })).status).toBe(201);
    expect(await balanceOf(IDS.E1)).toBe(7);
    await as('employer').post('/api/subscriptions/subscribe').send({ plan: 'free' });
    expect(await balanceOf(IDS.E1)).toBe(7);
    expect(await activeSubscriptions(IDS.E1)).toHaveLength(1);
  });

  it('is free-plan only: paid plans go through checkout', async () => {
    const res = await as('employer').post('/api/subscriptions/subscribe').send({ plan: 'starter' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('never downgrades an active paid plan', async () => {
    await db
      .insertInto('subscriptions')
      .values({ employer_id: IDS.E1, plan: 'growth', credits_per_month: 50, max_active_jobs: 20, price: 1499, status: 'active' })
      .execute();
    expect((await as('employer').post('/api/subscriptions/subscribe').send({ plan: 'free' })).status).toBe(409);
    expect(await activeSubscriptions(IDS.E1)).toEqual([{ plan: 'growth', status: 'active' }]);
  });

  it('reports the free plan when nothing is active', async () => {
    const res = await as('employer').get('/api/subscriptions/my');
    expect(res.body.data).toMatchObject({ plan: 'free', is_free: true });
  });
});
