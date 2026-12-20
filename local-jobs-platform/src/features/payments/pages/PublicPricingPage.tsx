import React from 'react';
import { Link } from 'react-router-dom';
import { Briefcase } from 'lucide-react';
import { ButtonLink, ErrorState, PageHeader, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { LEGAL_PATH } from '../../legal/documents';
import { cheapestPerCredit, useCreditPacks, usePlans } from '../api';
import { useBillingStatus } from '../billingStatus';
import { FreeLaunchPanel } from '../components/FreeLaunchPanel';
import { PackSummary } from '../components/PackSummary';
import { PlanFacts } from '../components/PlanFacts';

/** Prices without a way to pay. Razorpay's website review needs them visible without logging in. */
const PriceList: React.FC = () => {
  const { t } = useI18n();
  const packs = useCreditPacks();
  const plans = usePlans();
  const bestId = packs.data ? cheapestPerCredit(packs.data) : null;

  return (
    <>
      <section aria-labelledby="pricing-packs">
        <h2 id="pricing-packs" className="text-lg font-semibold text-gray-900">{t('payments.buyTitle')}</h2>
        <p className="mb-4 text-base text-gray-600">{t('payments.buyHint')}</p>
        {packs.isPending && <SkeletonList count={2} />}
        {packs.isError && <ErrorState compact error={packs.error} title={t('payments.packsError')} onRetry={() => packs.refetch()} />}
        {packs.data && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {packs.data.map((pack) => (
              <li key={pack.id} className="flex min-h-[64px] items-center justify-between gap-3 rounded-xl border-2 border-gray-200 bg-white p-4">
                <PackSummary pack={pack} best={pack.id === bestId} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="pricing-plans">
        <h2 id="pricing-plans" className="mb-3 text-lg font-semibold text-gray-900">{t('plans.title')}</h2>
        {plans.isPending && <SkeletonList count={3} />}
        {plans.isError && <ErrorState compact error={plans.error} title={t('plans.plansError')} onRetry={() => plans.refetch()} />}
        {plans.data && (
          <ul className="grid gap-4 md:grid-cols-3">
            {plans.data.map((plan) => (
              <li key={plan.id} className="flex flex-col rounded-xl border-2 border-gray-200 bg-white p-5">
                <PlanFacts plan={plan} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
};

/** The public /pricing page: what employers pay for, or the free-launch notice while they do not. */
export const PublicPricingPage: React.FC = () => {
  const { t } = useI18n();
  const { employerFree } = useBillingStatus();

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader title={t('pricing.title')} subtitle={t('pricing.subtitle')} backTo="/" />
      <main className="mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-6">
        {employerFree && <FreeLaunchPanel />}
        <PriceList />
        <ButtonLink to="/auth/phone?intent=employer" size="xl" fullWidth icon={<Briefcase className="h-5 w-5" aria-hidden="true" />}>
          {t('pricing.cta')}
        </ButtonLink>
        <nav aria-label={t('legal.moreTitle')} className="border-t border-gray-200 pt-4">
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {(['refund', 'terms', 'contact'] as const).map((doc) => (
              <li key={doc}>
                <Link to={LEGAL_PATH[doc]} className="inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline">
                  {t(`legal.${doc}Title`)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>
    </div>
  );
};
