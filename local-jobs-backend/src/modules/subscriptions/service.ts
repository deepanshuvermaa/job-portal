import { LEDGER_REASONS, SUBSCRIPTION_PLANS } from '../../domain/constants';
import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { assertEmployerPaymentsOn, publicStatus as billingStatus } from '../billing/service';
import * as paymentsRepo from '../payments/repository';
import { freeMonthlyRef } from './free-monthly';
import * as repo from './repository';

const FREE_PLAN = SUBSCRIPTION_PLANS[0];

export const listPlans = () => SUBSCRIPTION_PLANS;

export async function mySubscription(employerId: string) {
  const subscription = await repo.findActive(employerId);
  if (!subscription) {
    return {
      plan: FREE_PLAN.id,
      credits_per_month: FREE_PLAN.credits_per_month,
      max_active_jobs: FREE_PLAN.max_active_jobs,
      price: 0,
      status: 'active',
      is_free: true,
    };
  }
  return { ...subscription, plan_details: SUBSCRIPTION_PLANS.find(p => p.id === subscription.plan) ?? null };
}

/**
 * Activates the free plan and grants its monthly credits once per month (ref `<employer>:<YYYY-MM>`).
 * Paid plans are bought through /payments/create-order and /payments/verify (CONTRACTS §6 A2).
 */
export async function subscribeFree(employerId: string, planId: string) {
  if (planId !== FREE_PLAN.id) {
    await assertEmployerPaymentsOn();
    throw AppError.validation('Paid plans are bought through checkout');
  }
  return inTransaction(async trx => {
    // Never two active rows: an existing free row is replaced; a paid plan is never silently downgraded.
    const active = await repo.lockActive(employerId, trx);
    if (active.some(s => s.plan !== FREE_PLAN.id)) throw AppError.conflict('You already have an active paid plan');
    await repo.expire(active.map(s => s.id), trx);
    const subscription = await repo.insert(
      {
        employer_id: employerId,
        plan: FREE_PLAN.id,
        credits_per_month: FREE_PLAN.credits_per_month,
        max_active_jobs: FREE_PLAN.max_active_jobs,
        price: 0,
        status: 'active',
      },
      trx,
    );
    // Credits mean nothing while employers do not pay; the monthly ref stays unused until they do.
    if ((await billingStatus(trx)).employer_payments) {
      await paymentsRepo.grantCredits(
        {
          employerId,
          amount: FREE_PLAN.credits_per_month,
          reason: LEDGER_REASONS.freeMonthly,
          refId: freeMonthlyRef(employerId, new Date()),
        },
        trx,
      );
    }
    return subscription;
  });
}
