import React from 'react';
import { Check } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';
import { formatINR } from '../../../shared/lib/format';
import type { Plan } from '../api';
import { useBillingStatus } from '../billingStatus';

/** A plan's name, price and what it includes, with no way to buy it: the checkout card and the public price list both show this. */
export const PlanFacts: React.FC<{ plan: Plan; badge?: React.ReactNode }> = ({ plan, badge }) => {
  const { t } = useI18n();
  const { employerFree, freeJobLimit } = useBillingStatus();
  // While jobs are free, a plan must not promise fewer jobs than the free-launch limit already allows.
  const jobsLine =
    employerFree && plan.max_active_jobs < freeJobLimit
      ? t('plans.activeJobsLaunch', { count: freeJobLimit })
      : t(plan.max_active_jobs === 1 ? 'plans.activeJobsOne' : 'plans.activeJobs', { count: plan.max_active_jobs });
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-semibold text-gray-900">{plan.name}</h3>
        {badge}
      </div>
      <p className="mt-1 text-2xl font-semibold text-gray-900">
        {plan.price === 0 ? t('plans.free') : t('plans.perPeriod', { price: formatINR(plan.price) })}
      </p>
      <ul className="mt-4 space-y-2 flex-1">
        {[t('plans.credits', { count: plan.credits_per_month }), jobsLine].map((line) => (
          <li key={line} className="flex items-start gap-2 text-base text-gray-800">
            <Check className="h-5 w-5 text-green-600 shrink-0 mt-0.5" aria-hidden="true" />
            {line}
          </li>
        ))}
      </ul>
    </>
  );
};
