import { afterEach, describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { razorpayOrders } from '../../../test/helpers/mocks';
import { CREDIT_PACKS } from '../../domain/constants';
import { config } from '../../platform/config';
import { hmacHex } from '../../platform/payments/gateway';

useSeededDatabase();

const original = { ...config };
afterEach(() => {
  Object.assign(config, original);
});

const useRealGateway = () =>
  Object.assign(config, { PAYMENTS_MOCK: false, RAZORPAY_KEY_ID: 'rzp_test_key', RAZORPAY_KEY_SECRET: 'key-secret' });
const balanceOf = async (employerId: string) =>
  (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', employerId).executeTakeFirst())
    ?.credits_remaining ?? 0;
const transactionFor = (orderId: string) =>
  db.selectFrom('credit_transactions').selectAll().where('razorpay_order_id', '=', orderId).executeTakeFirstOrThrow();
const verify = (persona: 'employer' | 'otherEmployer', orderId: string, signature = 'mock', paymentId = 'pay_1') =>
  as(persona).post('/api/payments/verify').send({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature });

describe('GET /api/payments/packs (A1)', () => {
  it('is public and is the single source of pack pricing', async () => {
    const res = await anonymous().get('/api/payments/packs');
    expect(res.body.data).toEqual(CREDIT_PACKS);
  });
});

describe('POST /api/payments/create-order (§3.2 #3)', () => {
  it('prices a pack on the server and ignores any client amount', async () => {
    const res = await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15', amount: 1 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ amount: 399, credits: 15, currency: 'INR', mock: true });
    expect(await transactionFor(res.body.data.orderId)).toMatchObject({ amount: 399, credits: 15, status: 'pending', plan: null });
  });

  it('accepts credits only when they match a pack exactly', async () => {
    expect((await as('employer').post('/api/payments/create-order').send({ credits: 30 })).body.data.amount).toBe(699);
    const forged = await as('employer').post('/api/payments/create-order').send({ credits: 10_000, amount: 1 });
    expect(forged.status).toBe(400);
    expect(forged.body.code).toBe('VALIDATION_ERROR');
  });

  it('records a plan order with a pending subscription (A2)', async () => {
    const res = await as('employer').post('/api/payments/create-order').send({ plan: 'starter' });
    const orderId = res.body.data.orderId;
    expect(await transactionFor(orderId)).toMatchObject({ plan: 'starter', credits: 15, amount: 499 });
    const sub = await db.selectFrom('subscriptions').selectAll().where('razorpay_order_id', '=', orderId).executeTakeFirstOrThrow();
    expect(sub).toMatchObject({ employer_id: IDS.E1, plan: 'starter', status: 'pending', max_active_jobs: 5 });
  });

  it('hands a double tap the same pending order, and only one row exists (E-02)', async () => {
    const [a, b] = await Promise.all([1, 2].map(() => as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' })));
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.data.orderId).toBe(b.body.data.orderId);
    const rows = await db.selectFrom('credit_transactions').select('id').where('employer_id', '=', IDS.E1).where('credits', '=', 15).execute();
    expect(rows).toHaveLength(1);
  });

  it('starts a new order for a different product, and once the pending one is older than ten minutes', async () => {
    const first = (await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' })).body.data.orderId;
    const other = (await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_5' })).body.data.orderId;
    expect(other).not.toBe(first);
    await db.updateTable('credit_transactions').set({ created_at: new Date(Date.now() - 11 * 60_000) }).where('razorpay_order_id', '=', first).execute();
    const again = (await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' })).body.data.orderId;
    expect(again).not.toBe(first);
  });

  it('does not reuse an order another employer started, or one that is no longer pending', async () => {
    const mine = (await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' })).body.data.orderId;
    const theirs = (await as('otherEmployer').post('/api/payments/create-order').send({ pack_id: 'pack_15' })).body.data.orderId;
    expect(theirs).not.toBe(mine);
    await db.updateTable('credit_transactions').set({ status: 'failed' }).where('razorpay_order_id', '=', mine).execute();
    expect((await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' })).body.data.orderId).not.toBe(mine);
  });

  it('refuses the free plan and unknown plans at checkout', async () => {
    expect((await as('employer').post('/api/payments/create-order').send({ plan: 'free' })).status).toBe(400);
    expect((await as('employer').post('/api/payments/create-order').send({ plan: 'platinum' })).status).toBe(400);
  });

  it('sends the server price to Razorpay in paise when mock mode is off', async () => {
    useRealGateway();
    const res = await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' });
    expect(res.body.data).not.toHaveProperty('mock');
    expect(razorpayOrders.at(-1)).toMatchObject({ id: res.body.data.orderId, amount: 39900, currency: 'INR' });
  });

  it('hands back the pending order for the same pack without calling Razorpay again', async () => {
    useRealGateway();
    const calls = razorpayOrders.length;
    const res = await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_5' });
    expect(res.body.data.orderId).toBe(IDS.ORDER_E1);
    expect(razorpayOrders).toHaveLength(calls);
  });

  it('fails closed (503) when keys are missing and mock mode is off (§3.2 #5)', async () => {
    Object.assign(config, { PAYMENTS_MOCK: false, RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined });
    const res = await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_5' });
    expect(res.status).toBe(503);
  });
});

describe('POST /api/payments/verify (§3.2 #4, A6, A12, A16)', () => {
  it('adds the pack credits once; a replay returns { credits_added: 0, plan: null }', async () => {
    const first = await verify('employer', IDS.ORDER_E1);
    expect(first.body.data).toEqual({ credits_added: 5, plan: null });
    expect(await balanceOf(IDS.E1)).toBe(10);
    const replay = await verify('employer', IDS.ORDER_E1);
    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual({ credits_added: 0, plan: null });
    expect(await balanceOf(IDS.E1)).toBe(10);
  });

  it('activates a plan order and reports the plan once (A2, A16)', async () => {
    const order = await as('employer').post('/api/payments/create-order').send({ plan: 'starter' });
    const orderId = order.body.data.orderId;
    const first = await verify('employer', orderId, 'mock', 'pay_plan_1');
    expect(first.body.data).toEqual({ credits_added: 15, plan: 'starter' });
    const sub = await db.selectFrom('subscriptions').select(['status', 'started_at']).where('razorpay_order_id', '=', orderId).executeTakeFirstOrThrow();
    expect(sub.status).toBe('active');
    expect(sub.started_at).not.toBeNull();
    expect((await verify('employer', orderId, 'mock', 'pay_plan_1')).body.data).toEqual({ credits_added: 0, plan: null });
  });

  it("rejects another employer's order with PAYMENT_INVALID and leaves it pending", async () => {
    const res = await verify('otherEmployer', IDS.ORDER_E1);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PAYMENT_INVALID');
    expect((await transactionFor(IDS.ORDER_E1)).status).toBe('pending');
  });

  it('rejects a bad signature without marking the order failed (A12)', async () => {
    useRealGateway();
    const res = await verify('employer', IDS.ORDER_E1, 'f'.repeat(64));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PAYMENT_INVALID');
    expect((await transactionFor(IDS.ORDER_E1)).status).toBe('pending');
    expect(await balanceOf(IDS.E1)).toBe(5);
  });

  it('accepts a correct checkout signature when mock mode is off', async () => {
    useRealGateway();
    const signature = hmacHex('key-secret', `${IDS.ORDER_E1}|pay_real_1`);
    const res = await verify('employer', IDS.ORDER_E1, signature, 'pay_real_1');
    expect(res.body.data.credits_added).toBe(5);
  });
});

describe('POST /api/payments/webhook (§3.2 #6)', () => {
  const send = (payload: object | string, secret = config.RAZORPAY_WEBHOOK_SECRET as string) => {
    const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
    return anonymous()
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', hmacHex(secret, raw))
      .send(raw);
  };
  const captured = (orderId: string, paymentId = 'pay_hook_1') => ({
    event: 'payment.captured',
    payload: { payment: { entity: { id: paymentId, order_id: orderId } } },
  });

  it('verifies the HMAC over the raw body, including whitespace, and applies the payment', async () => {
    const raw = `{ "event": "payment.captured",   "payload": { "payment": { "entity": { "id": "pay_ws", "order_id": "${IDS.ORDER_E1}" } } } }`;
    const res = await send(raw);
    expect(res.status).toBe(200);
    expect(await balanceOf(IDS.E1)).toBe(10);
    expect((await send(raw)).status).toBe(200);
    expect(await balanceOf(IDS.E1)).toBe(10);
  });

  it('rejects a wrong signature with 400 and changes nothing', async () => {
    const res = await send(captured(IDS.ORDER_E1), 'wrong-secret');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PAYMENT_INVALID');
    expect(await balanceOf(IDS.E1)).toBe(5);
  });

  it('acknowledges an unknown order so Razorpay stops retrying', async () => {
    expect((await send(captured('order_unknown'))).status).toBe(200);
  });

  it('marks an order failed only from pending', async () => {
    const failed = { event: 'payment.failed', payload: { payment: { entity: { id: 'pay_f', order_id: IDS.ORDER_E1 } } } };
    await send(failed);
    expect((await transactionFor(IDS.ORDER_E1)).status).toBe('failed');
    await send(captured(IDS.ORDER_E1, 'pay_retry'));
    expect((await transactionFor(IDS.ORDER_E1)).status).toBe('completed');
    await send(failed);
    expect((await transactionFor(IDS.ORDER_E1)).status).toBe('completed');
  });

  // Plans are bought as one-off orders; nothing creates a Razorpay subscription or writes
  // razorpay_subscription_id, so the old renewal branch could never fire (#19, wave 4).
  it('acknowledges a subscription.charged event and grants nothing', async () => {
    await db
      .insertInto('subscriptions')
      .values({ employer_id: IDS.E2, plan: 'growth', credits_per_month: 50, max_active_jobs: 20, price: 1499, status: 'active', razorpay_subscription_id: 'sub_rzp_1' })
      .execute();
    const charged = {
      event: 'subscription.charged',
      payload: { subscription: { entity: { id: 'sub_rzp_1' } }, payment: { entity: { id: 'pay_renew_1' } } },
    };
    expect((await send(charged)).status).toBe(200);
    expect(await balanceOf(IDS.E2)).toBe(5);
  });
});

describe('GET /api/payments/credits', () => {
  it('returns the balance and history without signatures', async () => {
    const res = await as('employer').get('/api/payments/credits');
    expect(res.body.data.credits_remaining).toBe(5);
    expect(res.body.data.transactions[0]).not.toHaveProperty('razorpay_signature');
  });
});
