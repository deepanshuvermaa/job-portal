/**
 * #14: the free monthly credits are granted on the 1st only while employer payments are on. An admin who turns payments
 * on mid-month left every free employer with no credits until the next 1st. Turning them on grants this month's free
 * credits in the same transaction, under the same per-month ledger key, so nothing is granted twice.
 */
import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { givePlan } from '../../../test/helpers/hire-loop';
import { LEDGER_REASONS, SUBSCRIPTION_PLANS } from '../../domain/constants';
import grantFreeMonthly from '../../jobs/grant-free-monthly.job';
import { logger } from '../../platform/logger';
import { freeMonthlyRef } from '../subscriptions/free-monthly';

useSeededDatabase();

const FREE_CREDITS = SUBSCRIPTION_PLANS[0].credits_per_month;
const balance = async (id: string) =>
  (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', id).executeTakeFirst())?.credits_remaining ?? 0;
const freeGrants = (id: string) =>
  db.selectFrom('credit_ledger').select(['delta', 'ref_id']).where('employer_id', '=', id).where('reason', '=', LEDGER_REASONS.freeMonthly).execute();
const switchPayments = async (on: boolean) => (await asAdminRole('super_admin')).put('/api/admin/billing').send({ employer_payments_enabled: on });

describe('#14 turning employer payments on grants this month’s free credits', () => {
  it('grants them at once, keyed by the IST month', async () => {
    await db.updateTable('billing_settings').set({ employer_payments_enabled: false }).execute();
    const before = await balance(IDS.E1);
    expect((await switchPayments(true)).status).toBe(200);
    expect(await balance(IDS.E1)).toBe(before + FREE_CREDITS);
    expect(await freeGrants(IDS.E1)).toEqual([{ delta: FREE_CREDITS, ref_id: freeMonthlyRef(IDS.E1, new Date()) }]);
  });

  it('grants nothing twice: off and on again, and the monthly run, reuse the same key', async () => {
    await db.updateTable('billing_settings').set({ employer_payments_enabled: false }).execute();
    await switchPayments(true);
    await switchPayments(false);
    await switchPayments(true);
    const now = new Date();
    await grantFreeMonthly.run({ db, log: logger, now, periodKey: grantFreeMonthly.period(now) });
    expect(await freeGrants(IDS.E1)).toHaveLength(1);
  });

  it('follows the monthly rule: an employer on an active paid plan gets nothing extra', async () => {
    await givePlan(IDS.E1);
    await db.updateTable('billing_settings').set({ employer_payments_enabled: false }).execute();
    await switchPayments(true);
    expect(await freeGrants(IDS.E1)).toEqual([]);
  });

  it('turning payments off, or changing only the job limit, grants nothing', async () => {
    await switchPayments(false);
    await (await asAdminRole('super_admin')).put('/api/admin/billing').send({ free_active_job_limit: 9 });
    expect(await freeGrants(IDS.E1)).toEqual([]);
  });
});
