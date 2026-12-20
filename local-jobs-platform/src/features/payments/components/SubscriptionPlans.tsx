import React from 'react';
import toast from 'react-hot-toast';
import { Button, ErrorState, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate } from '../../../shared/lib/format';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { cn } from '../../../shared/lib/cn';
import { useActivateFreePlan, useMySubscription, usePlans, usePurchase, type MySubscription, type Plan } from '../api';
import { useBillingStatus } from '../billingStatus';
import { notifyPurchaseError } from '../notifyPurchase';
import { PlanFacts } from './PlanFacts';

/** A free plan reported with is_free has no subscription row yet, so it can still be started. */
const isCurrent = (plan: Plan, mine: MySubscription | undefined) =>
  Boolean(mine && mine.plan === plan.id && mine.status === 'active' && !mine.is_free);

const PlanCard: React.FC<{
  plan: Plan;
  mine: MySubscription | undefined;
  busy: boolean;
  /** Another purchase is running; the button waits instead of starting a second order. */
  locked: boolean;
  /** Employers do not pay yet: the plan is shown, not sold. */
  later: boolean;
  onChoose: (plan: Plan) => void;
}> = ({ plan, mine, busy, locked, later, onChoose }) => {
  const { t, lang } = useI18n();
  const current = isCurrent(plan, mine);
  const canStartFree = plan.price === 0 && Boolean(mine?.is_free);

  return (
    // A plan for later is set apart by a dashed border, not faded: opacity took its gray text below AA contrast.
    <li className={cn('flex flex-col rounded-xl border-2 bg-white p-5', current ? 'border-green-600' : 'border-gray-200', later && 'border-dashed')}>
      <PlanFacts plan={plan} badge={current && <span className="text-base font-medium text-green-800">{t('plans.current')}</span>} />
      {current && mine?.expires_at && (
        <p className="mt-3 text-base text-gray-600">{t('plans.validUntil', { date: formatDate(mine.expires_at, lang) })}</p>
      )}
      {later && <p className="mt-4 text-base font-medium text-gray-700">{t('payments.planLater')}</p>}
      {!later && !current && (plan.price > 0 || canStartFree) && (
        <Button className="mt-4" fullWidth variant={plan.price > 0 ? 'primary' : 'secondary'} loading={busy} disabled={locked} onClick={() => onChoose(plan)}>
          {plan.price > 0 ? t('plans.choose', { name: plan.name }) : t('plans.activateFree')}
        </Button>
      )}
    </li>
  );
};

/** Plans from /subscriptions/plans; paid plans go through the same checkout as credit packs (CONTRACTS §6 A2). */
export const SubscriptionPlans: React.FC = () => {
  const { t } = useI18n();
  const plans = usePlans();
  const mine = useMySubscription();
  const purchase = usePurchase();
  const activateFree = useActivateFreePlan();
  const { employerFree, known: billingKnown } = useBillingStatus();

  const choose = (plan: Plan) => {
    if (plan.price === 0) {
      activateFree.mutate(undefined, {
        onSuccess: () => toast.success(t('plans.freeActivated')),
        onError: (error) => toast.error(apiErrorMessage(error, t)),
      });
      return;
    }
    purchase.mutate(
      { purchase: { kind: 'plan', plan }, description: plan.name },
      {
        onSuccess: () => toast.success(t('plans.planActivated', { name: plan.name })),
        onError: (error) => notifyPurchaseError(error, t),
      }
    );
  };

  return (
    <section aria-labelledby="plans-title">
      <h2 id="plans-title" className="text-lg font-semibold text-gray-900 mb-3">
        {t('plans.title')}
      </h2>
      {(plans.isPending || mine.isPending || !billingKnown) && !plans.isError && <SkeletonList count={3} />}
      {plans.isError && <ErrorState compact error={plans.error} title={t('plans.plansError')} onRetry={() => plans.refetch()} />}
      {plans.data && !mine.isPending && billingKnown && (
        <ul className="grid gap-4 md:grid-cols-3">
          {plans.data.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              mine={mine.data}
              locked={purchase.busy}
              later={employerFree}
              busy={(purchase.busy && purchase.variables?.purchase.kind === 'plan' && purchase.variables.purchase.plan.id === plan.id) || (plan.price === 0 && activateFree.isPending)}
              onChoose={choose}
            />
          ))}
        </ul>
      )}
    </section>
  );
};
