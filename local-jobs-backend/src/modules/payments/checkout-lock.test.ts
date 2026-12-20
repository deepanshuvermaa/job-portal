/** RV-05: a checkout never waits on another one of the same employer while holding a database connection. */
import { describe, expect, it, vi } from 'vitest';
import { anonymous, as, useSeededDatabase } from '../../../test/helpers/db-test';

const GATEWAY_DELAY_MS = 1500;
vi.mock('../../platform/payments/gateway', async importOriginal => {
  const actual = await importOriginal<typeof import('../../platform/payments/gateway')>();
  return {
    ...actual,
    paymentGateway: () => {
      const real = actual.paymentGateway();
      return {
        ...real,
        createOrder: async (order: Parameters<typeof real.createOrder>[0]) => {
          await new Promise(r => setTimeout(r, GATEWAY_DELAY_MS));
          return real.createOrder(order);
        },
      };
    },
  };
});

useSeededDatabase();

describe('POST /api/payments/create-order under parallel checkouts', () => {
  it('answers CHECKOUT_IN_PROGRESS at once to the others, keeps the API responsive, and reuses the order afterwards', async () => {
    const checkouts = Array.from({ length: 10 }, () => as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' }));
    const settled = Promise.all(checkouts.map(c => c.then(r => r)));
    await new Promise(r => setTimeout(r, 300));
    const started = Date.now();
    const ready = await anonymous().get('/ready');
    expect([ready.status, Date.now() - started < 1000]).toEqual([200, true]);

    const results = await settled;
    const created = results.filter(r => r.status === 200 || r.status === 201);
    const refused = results.filter(r => r.status === 409);
    expect(created).toHaveLength(1);
    expect(refused).toHaveLength(9);
    expect(new Set(refused.map(r => r.body.code))).toEqual(new Set(['CHECKOUT_IN_PROGRESS']));
    expect(refused[0].body.error).toBe('A payment window is already open. Finish it, or try again in a moment.');

    const retry = await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' });
    expect(retry.body.data.orderId).toBe(created[0].body.data.orderId);
  }, 30_000);
});
