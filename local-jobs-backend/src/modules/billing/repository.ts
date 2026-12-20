import { sql } from 'kysely';
import { LEDGER_REASONS, SUBSCRIPTION_PLANS } from '../../domain/constants';
import { db, type Executor } from '../../platform/db/db';
import { istMonth } from '../../domain/ist';

export interface BillingSettingsRow {
  employer_payments_enabled: boolean;
  worker_payments_enabled: boolean;
  free_active_job_limit: number;
  updated_at: Date | null;
  updated_by: string | null;
}

const COLUMNS = ['employer_payments_enabled', 'worker_payments_enabled', 'free_active_job_limit', 'updated_at', 'updated_by'] as const;

export async function find(conn: Executor = db): Promise<BillingSettingsRow | undefined> {
  const row = await conn.selectFrom('billing_settings').select(COLUMNS).where('id', '=', 1).executeTakeFirst();
  return row && { ...row, updated_at: row.updated_at as Date | null };
}

export async function lock(conn: Executor): Promise<BillingSettingsRow | undefined> {
  const row = await conn.selectFrom('billing_settings').select(COLUMNS).where('id', '=', 1).forUpdate().executeTakeFirst();
  return row && { ...row, updated_at: row.updated_at as Date | null };
}

export async function update(
  values: Partial<Pick<BillingSettingsRow, 'employer_payments_enabled' | 'worker_payments_enabled' | 'free_active_job_limit'>>,
  adminId: string,
  conn: Executor,
): Promise<void> {
  await conn
    .insertInto('billing_settings')
    .values({ id: 1, ...values, updated_by: adminId })
    .onConflict(oc => oc.column('id').doUpdateSet({ ...values, updated_by: adminId, updated_at: sql`now()` }))
    .execute();
}

/** Who last changed the switch, for the console: the email if there is one, else the phone's last digits. */
export async function adminLabel(userId: string): Promise<string | null> {
  const row = await db.selectFrom('users').select(['email', 'phone']).where('id', '=', userId).executeTakeFirst();
  if (!row) return null;
  return row.email?.trim() || `Admin ••${row.phone.slice(-4)}`;
}

export async function impact(): Promise<{ employers_total: number; employers_with_zero_credits: number; active_paid_subscriptions: number }> {
  const { rows } = await sql<{ employers_total: number; employers_with_zero_credits: number; active_paid_subscriptions: number }>`
    select
      (select count(*)::int from users u where u.role = 'employer' and u.is_active and u.deleted_at is null) as employers_total,
      (select count(*)::int from users u
        where u.role = 'employer' and u.is_active and u.deleted_at is null
          and coalesce((select c.credits_remaining from credits c where c.employer_id = u.id), 0) = 0) as employers_with_zero_credits,
      (select count(*)::int from subscriptions s
        where s.status = 'active' and s.price > 0 and (s.expires_at is null or s.expires_at > now())) as active_paid_subscriptions`.execute(db);
  return rows[0];
}

/**
 * Grants the free plan's monthly credits to each live employer without an active paid plan, for the IST month of
 * `now`. The ledger ref is `<employer>:<YYYY-MM>`, so the 1st-of-month run, turning payments on mid-month and the
 * employer starting the free plan themselves never grant twice. Returns how many employers were considered.
 */
export async function grantFreeMonthlyCredits(conn: Executor, now: Date): Promise<number> {
  // One statement, not one round trip per employer: it runs inside the admin's switch-on request (#14).
  // The ref is freeMonthlyRef(id, now), built in SQL; the switch-on test checks the two agree.
  const { rows } = await sql<{ employers: number }>`
    select count(*)::int as employers from (
      select public.grant_credits(u.id, ${SUBSCRIPTION_PLANS[0].credits_per_month}, ${LEDGER_REASONS.freeMonthly}, u.id || ':' || ${istMonth(now)})
        from users u
       where u.role = 'employer' and u.is_active and u.deleted_at is null
         and not exists (
           select 1 from subscriptions s
            where s.employer_id = u.id and s.status = 'active' and s.price > 0
              and (s.expires_at is null or s.expires_at > ${now}))
    ) granted`.execute(conn);
  return rows[0]?.employers ?? 0;
}
