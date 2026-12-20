import React from 'react';
import { ChevronDown } from 'lucide-react';
import { PageHeader, Skeleton } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { FreeLaunchPanel } from '../features/payments/components/FreeLaunchPanel';
import { useBillingStatus } from '../features/payments/billingStatus';
import { CreditPurchase } from '../features/payments/components/CreditPurchase';
import { InvoiceList } from '../features/payments/components/InvoiceList';
import { LedgerHistory } from '../features/payments/components/LedgerHistory';
import { SubscriptionPlans } from '../features/payments/components/SubscriptionPlans';

const FAQ_KEYS = ['Credits', 'Plan', 'Pay'] as const;

export const EmployerPricingPage: React.FC = () => {
  const { t } = useI18n();
  const { employerPays, employerFree } = useBillingStatus();

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('payments.pageTitle')} subtitle={employerPays ? t('payments.pageSubtitle') : employerFree ? t('payments.freeBody') : undefined} backTo="/employer/dashboard" />
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-10">
        {/* Neither the paid nor the free offer until the billing status is known (m1). */}
        {employerPays ? <CreditPurchase /> : employerFree ? <FreeLaunchPanel /> : <Skeleton className="h-40 w-full" />}
        <SubscriptionPlans />
        <LedgerHistory />
        <InvoiceList />
        {employerPays && (
        <section aria-labelledby="pricing-faq">
          <h2 id="pricing-faq" className="text-lg font-semibold text-gray-900 mb-3">
            {t('payments.faqTitle')}
          </h2>
          <div className="space-y-3">
            {FAQ_KEYS.map((key) => (
              <details key={key} className="group rounded-xl border border-gray-200 bg-white">
                <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-base font-semibold text-gray-900">
                  {t(`payments.faq${key}Q`)}
                  <ChevronDown className="h-5 w-5 shrink-0 text-gray-500 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="px-4 pb-4 text-base text-gray-700">{t(`payments.faq${key}A`)}</p>
              </details>
            ))}
          </div>
        </section>
        )}
      </div>
    </div>
  );
};
