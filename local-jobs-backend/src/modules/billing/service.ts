import { config, isProduction, paymentsMockEnabled } from '../../platform/config';
import { inTransaction, type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import * as adminRepo from '../admin/repository';
import * as repo from './repository';
import type { UpdateBillingInput } from './schemas';

/** What a missing row means: employers are charged (the integrity-safe fallback), workers are not. */
const DEFAULTS = { employer_payments: true, worker_payments: false, free_active_job_limit: 10 };

export async function publicStatus(conn?: Executor) {
  const row = await repo.find(conn);
  if (!row) return DEFAULTS;
  return {
    employer_payments: row.employer_payments_enabled,
    worker_payments: row.worker_payments_enabled,
    free_active_job_limit: row.free_active_job_limit,
  };
}

/** Checkout guard: orders and paid-plan subscriptions are refused while employers do not pay. verify and the webhook skip it. */
export async function assertEmployerPaymentsOn(): Promise<void> {
  if (!(await publicStatus()).employer_payments) {
    throw new AppError('PAYMENTS_DISABLED', 409, 'Payments are switched off right now. Everything is free.');
  }
}

export function readiness() {
  return {
    razorpay_keys: Boolean(config.RAZORPAY_KEY_ID && config.RAZORPAY_KEY_SECRET),
    webhook_secret: Boolean(config.RAZORPAY_WEBHOOK_SECRET),
    mock: paymentsMockEnabled(),
  };
}

/** What job_slot_limit() gives a verified employer with no plan (migration 20261220140000); the admin page tells the admin so. */
export const VERIFIED_JOB_LIMIT = 3;

export async function adminView() {
  const [row, impact] = await Promise.all([repo.find(), repo.impact()]);
  const settings = row ?? { employer_payments_enabled: true, worker_payments_enabled: false, free_active_job_limit: 10, updated_at: null, updated_by: null };
  return {
    settings: {
      employer_payments_enabled: settings.employer_payments_enabled,
      worker_payments_enabled: settings.worker_payments_enabled,
      free_active_job_limit: settings.free_active_job_limit,
    },
    readiness: readiness(),
    base_job_limit: VERIFIED_JOB_LIMIT,
    impact,
    updated_by_name: settings.updated_by ? await repo.adminLabel(settings.updated_by) : null,
    updated_at: settings.updated_at,
  };
}

/** Real money needs real keys: turning employer payments on in production without them would fail every checkout. */
function assertConfiguredToCharge(): void {
  const ready = readiness();
  if (isProduction() && !(ready.razorpay_keys && ready.webhook_secret)) {
    throw new AppError(
      'PAYMENTS_NOT_CONFIGURED',
      409,
      'Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET on Railway before turning payments on.',
    );
  }
}

export async function update(ctx: { adminId: string; ip?: string; userAgent?: string }, input: UpdateBillingInput) {
  await inTransaction(async trx => {
    const current = await repo.lock(trx);
    const before = {
      employer_payments_enabled: current?.employer_payments_enabled ?? true,
      worker_payments_enabled: current?.worker_payments_enabled ?? false,
      free_active_job_limit: current?.free_active_job_limit ?? 10,
    };
    const changes = (Object.keys(input) as (keyof typeof before)[]).filter(key => input[key] !== undefined && input[key] !== before[key]);
    if (changes.length === 0) return;
    if (changes.includes('employer_payments_enabled') && input.employer_payments_enabled) assertConfiguredToCharge();
    await repo.update(Object.fromEntries(changes.map(key => [key, input[key]])), ctx.adminId, trx);
    for (const key of changes) {
      await adminRepo.audit({ ...ctx, action: `billing_${key}`, targetType: 'setting', targetId: 'billing', details: { from: before[key], to: input[key] ?? null } }, trx);
    }
    // The 1st-of-month grant skipped this month while payments were off; without this, free employers would start
    // paying with nothing until the next 1st (#14). Same per-month ledger key, so it never grants twice.
    if (changes.includes('employer_payments_enabled') && input.employer_payments_enabled) await repo.grantFreeMonthlyCredits(trx, new Date());
  });
  return adminView();
}
