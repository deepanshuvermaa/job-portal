import { sql } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { asAdminRole } from '../../../test/helpers/admin';
import { IDS } from '../../../test/helpers/fixtures';
import { hoursFromNow } from '../../../test/helpers/hire-loop';
import { logger } from '../../platform/logger';
import { config } from '../../platform/config';
import grantFreeMonthly from '../../jobs/grant-free-monthly.job';
import { ROLE_PERMISSIONS } from '../admin/permissions';

useSeededDatabase();

const original = { ...config };
afterEach(() => {
  Object.assign(config, original);
});

const setEmployerPayments = (on: boolean, limit = 10) =>
  db.updateTable('billing_settings').set({ employer_payments_enabled: on, free_active_job_limit: limit }).execute();
const balance = async (id: string) =>
  (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', id).executeTakeFirst())?.credits_remaining ?? 0;
const newJob = { title: 'Cook', description: 'Cook meals', job_type: 'cook', employment_type: 'full-time', city: 'Pune' };
const audits = () => db.selectFrom('admin_logs').selectAll().where('target_type', '=', 'setting').orderBy('action').execute();
const asProduction = () => Object.assign(config, { NODE_ENV: 'production', RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined, RAZORPAY_WEBHOOK_SECRET: undefined });

describe('GET /api/billing/status', () => {
  it('is public, cacheable for 30 s and reports the stored switches', async () => {
    await setEmployerPayments(false, 7);
    const res = await anonymous().get('/api/billing/status');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=30');
    expect(res.body.data).toEqual({ employer_payments: false, worker_payments: false, free_active_job_limit: 7 });
  });

  it('charges when the settings row is missing', async () => {
    await db.deleteFrom('billing_settings').execute();
    expect((await anonymous().get('/api/billing/status')).body.data.employer_payments).toBe(true);
    expect((await sql<{ on: boolean }>`select employer_payments_enabled() as on`.execute(db)).rows[0].on).toBe(true);
  });
});

describe('admin billing API', () => {
  it('belongs to super_admin only', async () => {
    expect(ROLE_PERMISSIONS.super_admin).toContain('billing.manage');
    expect(ROLE_PERMISSIONS.moderator).not.toContain('billing.manage');
    const moderator = await asAdminRole('moderator');
    expect((await moderator.get('/api/admin/billing')).status).toBe(403);
    expect((await moderator.put('/api/admin/billing').send({ employer_payments_enabled: false })).status).toBe(403);
    expect((await as('employer').get('/api/admin/billing')).status).toBe(403);
    expect((await anonymous().get('/api/admin/billing')).status).toBe(401);
    expect((await audits())).toHaveLength(0);
  });

  it('shows settings, readiness, impact and who changed it', async () => {
    const admin = await asAdminRole('super_admin');
    await admin.put('/api/admin/billing').send({ free_active_job_limit: 12 });
    const res = await admin.get('/api/admin/billing');
    expect(res.status).toBe(200);
    expect(res.body.data.settings).toEqual({ employer_payments_enabled: true, worker_payments_enabled: false, free_active_job_limit: 12 });
    expect(res.body.data.base_job_limit).toBe(3);
    expect(res.body.data.readiness).toEqual({ razorpay_keys: expect.any(Boolean), webhook_secret: expect.any(Boolean), mock: true });
    expect(res.body.data.impact).toMatchObject({ employers_total: 2, employers_with_zero_credits: expect.any(Number), active_paid_subscriptions: expect.any(Number) });
    expect(res.body.data.updated_by_name).toMatch(/^Admin ••/);
    expect(res.body.data.updated_at).toBeTruthy();
  });

  it('counts employers with no credits for the confirm dialog', async () => {
    await db.updateTable('credits').set({ credits_remaining: 0 }).where('employer_id', '=', IDS.E2).execute();
    const admin = await asAdminRole('super_admin');
    expect((await admin.get('/api/admin/billing')).body.data.impact.employers_with_zero_credits).toBeGreaterThanOrEqual(1);
  });

  it('audits each changed field with from and to, and writes nothing for a no-op', async () => {
    const admin = await asAdminRole('super_admin');
    const res = await admin.put('/api/admin/billing').send({ employer_payments_enabled: false, worker_payments_enabled: true, free_active_job_limit: 10 });
    expect(res.status).toBe(200);
    const rows = await audits();
    expect(rows.map(r => [r.action, r.details])).toEqual([
      ['billing_employer_payments_enabled', { from: true, to: false }],
      ['billing_worker_payments_enabled', { from: false, to: true }],
    ]);
    expect(rows[0]).toMatchObject({ admin_id: admin.id, target_id: 'billing' });
    await admin.put('/api/admin/billing').send({ employer_payments_enabled: false });
    expect(await audits()).toHaveLength(2);
  });

  it('rejects an empty body, unknown fields and an out-of-range limit', async () => {
    const admin = await asAdminRole('super_admin');
    for (const body of [{}, { surprise: true }, { free_active_job_limit: 0 }, { free_active_job_limit: 101 }]) {
      expect((await admin.put('/api/admin/billing').send(body)).status).toBe(400);
    }
  });

  it('refuses to turn employer payments on in production without Razorpay keys, but always lets them be turned off', async () => {
    const admin = await asAdminRole('super_admin');
    await setEmployerPayments(false);
    asProduction();
    const refused = await admin.put('/api/admin/billing').send({ employer_payments_enabled: true });
    expect([refused.status, refused.body.code]).toEqual([409, 'PAYMENTS_NOT_CONFIGURED']);
    expect((await anonymous().get('/api/billing/status')).body.data.employer_payments).toBe(false);
    expect(await audits()).toHaveLength(0);

    Object.assign(config, { RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w' });
    expect((await admin.put('/api/admin/billing').send({ employer_payments_enabled: true })).status).toBe(200);
    asProduction();
    expect((await admin.put('/api/admin/billing').send({ employer_payments_enabled: false })).status).toBe(200);
  });
});

describe('free mode gates (employer payments off)', () => {
  it('unlocks a contact with no credit spent, marks it unpaid and keeps it after payments go on', async () => {
    await setEmployerPayments(false);
    const before = await balance(IDS.E1);
    const res = await as('employer').post('/api/unlocks').send({ worker_id: IDS.W1, application_id: IDS.APP1 });
    expect(res.status).toBe(201);
    expect(await balance(IDS.E1)).toBe(before);
    expect(await db.selectFrom('credit_ledger').select('id').where('reason', '=', 'contact_unlock').execute()).toHaveLength(0);
    expect(await db.selectFrom('contact_unlocks').select(['paid', 'credits_spent']).executeTakeFirstOrThrow()).toEqual({ paid: false, credits_spent: 0 });

    await setEmployerPayments(true);
    const again = await as('employer').post('/api/unlocks').send({ worker_id: IDS.W1 });
    expect([again.status, again.body.data.already]).toEqual([200, true]);
    expect(await balance(IDS.E1)).toBe(before);
    expect((await as('employer').get(`/api/unlocks/${IDS.W1}`)).status).toBe(200);
  });

  it('works for an employer with zero credits, and still enforces the daily limit', async () => {
    await setEmployerPayments(false);
    await db.updateTable('credits').set({ credits_remaining: 0 }).where('employer_id', '=', IDS.E1).execute();
    expect((await as('employer').post('/api/unlocks').send({ worker_id: IDS.W1 })).status).toBe(201);
    const limited = await sql`select * from unlock_contact(${IDS.E1}, ${IDS.W2}, null, 1)`.execute(db).catch(e => e);
    expect(String(limited.message ?? limited)).toContain('RATE_LIMITED');
  });

  it('books an interview free, and a no-show then refunds nothing', async () => {
    await setEmployerPayments(false);
    const before = await balance(IDS.E1);
    const res = await as('employer')
      .post('/api/interviews/schedule')
      .send({ application_id: IDS.APP1, interview_type: 'call', scheduled_at: hoursFromNow(30).toISOString(), location: 'Shop 4' });
    expect(res.status).toBe(201);
    expect(await balance(IDS.E1)).toBe(before);
    const [{ id }] = await db.selectFrom('scheduled_interviews').select('id').execute();
    await db.updateTable('scheduled_interviews').set({ scheduled_at: hoursFromNow(-2) }).where('id', '=', id).execute();
    const noShow = await as('employer').post(`/api/interviews/${id}/no-show`).send({});
    expect(noShow.status).toBe(200);
    expect(noShow.body.data.refunded).toBe(false);
    expect(await balance(IDS.E1)).toBe(before);
  });

  it('lets an employer hold up to the free limit, then says so with details.free', async () => {
    await setEmployerPayments(false, 4);
    expect((await as('employer').post('/api/employers/jobs').send(newJob)).status).toBe(201);
    expect((await as('employer').post('/api/employers/jobs').send(newJob)).status).toBe(201);
    const second = await as('employer').post('/api/employers/jobs').send(newJob);
    expect([second.status, second.body.code]).toEqual([403, 'PLAN_LIMIT']);
    expect(second.body.details).toEqual({ limit: 4, free: true });
    expect(second.body.error).toBe('You can have up to 4 active jobs at a time. Close one to post another.');
    expect(second.body.error).not.toMatch(/upgrade/i);
  });

  it('never lowers a limit the plan already gives', async () => {
    await setEmployerPayments(false, 1);
    const { rows } = await sql<{ limit: number }>`select job_slot_limit(${IDS.E1}) as limit`.execute(db);
    expect(rows[0].limit).toBeGreaterThanOrEqual(3);
  });

  it('skips the monthly credit grant and says so', async () => {
    await setEmployerPayments(false);
    const before = await balance(IDS.E1);
    const infos: string[] = [];
    const log = Object.assign(Object.create(logger), { info: (...a: unknown[]) => infos.push(String(a.at(-1))) });
    const now = new Date('2027-01-01T00:05:00+05:30');
    await grantFreeMonthly.run({ db, log, now, periodKey: grantFreeMonthly.period(now) });
    expect(await balance(IDS.E1)).toBe(before);
    expect(infos.join()).toContain('skipped');
  });
});

describe('checkout while employer payments are off', () => {
  it('refuses create-order and paid-plan subscribe with PAYMENTS_DISABLED', async () => {
    await setEmployerPayments(false);
    const order = await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' });
    expect([order.status, order.body.code, order.body.error]).toEqual([409, 'PAYMENTS_DISABLED', 'Payments are switched off right now. Everything is free.']);
    const plan = await as('employer').post('/api/payments/create-order').send({ plan: 'starter' });
    expect(plan.body.code).toBe('PAYMENTS_DISABLED');
    const sub = await as('employer').post('/api/subscriptions/subscribe').send({ plan: 'starter' });
    expect([sub.status, sub.body.code]).toEqual([409, 'PAYMENTS_DISABLED']);
    expect(await db.selectFrom('credit_transactions').select('id').where('razorpay_order_id', 'like', 'mock_order_%').execute()).toHaveLength(0);
  });

  it('still settles an order created while on and verified after switching off, and keeps invoices viewable', async () => {
    const order = await as('employer').post('/api/payments/create-order').send({ pack_id: 'pack_15' });
    const before = await balance(IDS.E1);
    await setEmployerPayments(false);
    const verified = await as('employer')
      .post('/api/payments/verify')
      .send({ razorpay_order_id: order.body.data.orderId, razorpay_payment_id: 'pay_late', razorpay_signature: 'mock' });
    expect([verified.status, verified.body.data.credits_added]).toEqual([200, 15]);
    expect(await balance(IDS.E1)).toBe(before + 15);
    expect((await as('employer').get('/api/payments/invoices')).status).toBe(200);
  });
});
