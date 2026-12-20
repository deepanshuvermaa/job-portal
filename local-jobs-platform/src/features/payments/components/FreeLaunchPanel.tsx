import React from 'react';
import { Check } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';
import { useBillingStatus } from '../billingStatus';

/** Shown in place of the credit packs while employers do not pay (CONTRACTS A26). */
export const FreeLaunchPanel: React.FC = () => {
  const { t } = useI18n();
  const { freeJobLimit } = useBillingStatus();
  const lines = [t('payments.freeUnlock'), t('payments.freeInterview'), t('payments.freeJobs', { count: freeJobLimit })];
  return (
    <section aria-labelledby="free-launch-title" className="rounded-xl border border-green-200 bg-green-50 p-5">
      <h2 id="free-launch-title" className="text-lg font-semibold text-gray-900">{t('payments.freeTitle')}</h2>
      <p className="mt-1 text-base text-gray-800">{t('payments.freeBody')}</p>
      <ul className="mt-3 space-y-2">
        {lines.map((line) => (
          <li key={line} className="flex items-start gap-2 text-base text-gray-900">
            <Check className="mt-0.5 h-5 w-5 shrink-0 text-green-700" aria-hidden="true" />
            {line}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-base text-gray-700">{t('payments.freeLater')}</p>
    </section>
  );
};
