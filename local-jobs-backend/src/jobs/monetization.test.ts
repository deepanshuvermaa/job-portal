import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../test/helpers/db-test';
import { IDS } from '../../test/helpers/fixtures';
import { cloudinaryUploads } from '../../test/helpers/mocks';
import { logger } from '../platform/logger';
import expireSubscriptions from './expire-subscriptions.job';
import generateInvoicePdf from './generate-invoice-pdf.job';
import grantFreeMonthly from './grant-free-monthly.job';
import type { JobContext, JobDefinition } from './types';

useSeededDatabase();

const run = (job: JobDefinition, now: Date) => job.run({ db, log: logger, now, periodKey: job.period(now) } satisfies JobContext);
const balance = async (id: string) =>
  (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', id).executeTakeFirst())?.credits_remaining ?? 0;
const grants = (id: string) =>
  db.selectFrom('credit_ledger').selectAll().where('employer_id', '=', id).where('reason', '=', 'free_monthly').execute();

describe('grant-free-monthly', () => {
  const firstOfJanuary = new Date('2027-01-01T00:05:00+05:30');

  it('uses the IST month as its period, so 31 Dec 23:59 UTC is still December in the evening but January in IST', () => {
    expect(grantFreeMonthly.period(new Date('2026-12-31T18:35:00Z'))).toBe('2027-01');
    expect(grantFreeMonthly.period(new Date('2026-12-31T18:25:00Z'))).toBe('2026-12');
  });

  it('grants the free plan credits once per employer per month, however often it runs', async () => {
    await run(grantFreeMonthly, firstOfJanuary);
    await run(grantFreeMonthly, firstOfJanuary);
    await run(grantFreeMonthly, new Date('2027-01-17T10:00:00+05:30'));
    expect(await balance(IDS.E1)).toBe(7);
    expect(await balance(IDS.E2)).toBe(7);
    expect(await grants(IDS.E1)).toHaveLength(1);
    expect((await grants(IDS.E1))[0]).toMatchObject({ delta: 2, ref_id: `${IDS.E1}:2027-01` });
    await run(grantFreeMonthly, new Date('2027-02-01T00:05:00+05:30'));
    expect(await balance(IDS.E1)).toBe(9);
  });

  it('never grants to workers, admins, suspended or deleted accounts', async () => {
    await run(grantFreeMonthly, firstOfJanuary);
    const ledger = await db.selectFrom('credit_ledger').select('employer_id').where('reason', '=', 'free_monthly').execute();
    expect(ledger.map(l => l.employer_id).sort()).toEqual([IDS.E1, IDS.E2]);
  });

  it('skips employers on an active paid plan and includes those whose paid plan lapsed', async () => {
    await db
      .insertInto('subscriptions')
      .values([
        { employer_id: IDS.E1, plan: 'starter', credits_per_month: 15, max_active_jobs: 5, price: 499, status: 'active', expires_at: new Date('2027-01-20T00:00:00Z') },
        { employer_id: IDS.E2, plan: 'starter', credits_per_month: 15, max_active_jobs: 5, price: 499, status: 'active', expires_at: new Date('2026-12-25T00:00:00Z') },
      ])
      .execute();
    await run(grantFreeMonthly, firstOfJanuary);
    expect(await grants(IDS.E1)).toHaveLength(0);
    expect(await grants(IDS.E2)).toHaveLength(1);
  });

  it('does not double-grant when the employer already started the free plan this month', async () => {
    const { freeMonthlyRef } = await import('../modules/subscriptions/free-monthly');
    await sql`select grant_credits(${IDS.E1}, 2, 'free_monthly', ${freeMonthlyRef(IDS.E1, firstOfJanuary)})`.execute(db);
    await run(grantFreeMonthly, firstOfJanuary);
    expect(await grants(IDS.E1)).toHaveLength(1);
  });
});

describe('expire-subscriptions', () => {
  const now = new Date('2027-01-10T01:00:00Z');
  const base = { employer_id: IDS.E1, plan: 'starter', credits_per_month: 15, max_active_jobs: 5, price: 499 };

  it('expires only active subscriptions past their end, and is safe to repeat', async () => {
    await db
      .insertInto('subscriptions')
      .values([
        { ...base, status: 'active', expires_at: new Date('2027-01-09T00:00:00Z') },
        { ...base, employer_id: IDS.E2, status: 'active', expires_at: new Date('2027-01-11T00:00:00Z') },
        { ...base, plan: 'free', price: 0, status: 'active', expires_at: null },
        { ...base, status: 'cancelled', expires_at: new Date('2027-01-01T00:00:00Z') },
      ])
      .execute();
    await run(expireSubscriptions, now);
    await run(expireSubscriptions, now);
    const rows = await db.selectFrom('subscriptions').select(['employer_id', 'plan', 'status', 'expires_at']).execute();
    const status = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).map(r => r.status);
    expect(status(r => r.employer_id === IDS.E1 && r.plan === 'starter' && r.status !== 'cancelled')).toEqual(['expired']);
    expect(status(r => r.employer_id === IDS.E2)).toEqual(['active']);
    expect(status(r => r.plan === 'free')).toEqual(['active']);
    expect(status(r => r.status === 'cancelled')).toEqual(['cancelled']);
  });
});

describe('generate-invoice-pdf', () => {
  const pay = () => as('employer').post('/api/payments/verify').send({ razorpay_order_id: IDS.ORDER_E1, razorpay_payment_id: 'pay_1', razorpay_signature: 'mock' });

  it('stores one private PDF per invoice, once, and the download then goes through a signed URL', async () => {
    await pay();
    cloudinaryUploads.length = 0;
    await run(generateInvoicePdf, new Date());
    await run(generateInvoicePdf, new Date());
    expect(cloudinaryUploads).toHaveLength(1);
    expect(cloudinaryUploads[0]).toMatchObject({ type: 'authenticated' });
    const invoice = await db.selectFrom('invoices').selectAll().executeTakeFirstOrThrow();
    expect(invoice.pdf_url).toMatch(/^cld:job-platform\/invoices\/user-employer-1\/LJ-\d{4}-\d{2}-000001$/);

    const res = await as('employer').get(`/api/payments/invoices/${invoice.id}/pdf`);
    expect(res.status).toBe(200);
    expect(res.body.data.url).toContain('signature=test-signature');
    expect((await as('employer').get('/api/payments/invoices')).body.data[0].pdf_ready).toBe(true);
  });

  it('has a per-minute period', () => {
    expect(generateInvoicePdf.period(new Date('2026-12-20T09:30:45Z'))).toBe('2026-12-20T09:30');
  });
});
