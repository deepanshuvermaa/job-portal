import React, { useState } from 'react';
import { ListChecks } from 'lucide-react';
import { EmptyState, ErrorState, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate } from '../../../shared/lib/format';
import { cn } from '../../../shared/lib/cn';
import { Pager } from './Pager';
import { HISTORY_PAGE_SIZE, useLedger } from '../api';
import { useBillingStatus } from '../billingStatus';

const KNOWN_REASONS = new Set([
  'payment',
  'contact_unlock',
  'interview_spend',
  'interview_refund',
  'no_show_refund',
  'free_monthly',
  'subscription_renewal',
  'admin_grant',
  'opening_balance',
]);

const toTop = () => window.scrollTo({ top: 0 });

/** Where every credit went: bought, spent, returned or given free. */
export const LedgerHistory: React.FC = () => {
  const { t, lang } = useI18n();
  const [page, setPage] = useState(1);
  const ledger = useLedger(page);
  const { employerPays, employerFree } = useBillingStatus();
  const totalPages = Math.max(1, Math.ceil((ledger.data?.total ?? 0) / HISTORY_PAGE_SIZE));

  return (
    <section aria-labelledby="ledger-title">
      <h2 id="ledger-title" className="mb-3 text-lg font-semibold text-gray-900">
        {t('payments.ledgerTitle')}
      </h2>
      {ledger.isPending && <SkeletonList count={3} />}
      {ledger.isError && <ErrorState compact error={ledger.error} title={t('payments.ledgerError')} onRetry={() => ledger.refetch()} />}
      {ledger.data && ledger.data.rows.length === 0 && (
        <EmptyState
          icon={ListChecks}
          title={t('payments.ledgerEmpty')}
          description={employerPays ? t('payments.ledgerEmptyHint') : employerFree ? t('payments.ledgerEmptyFree') : undefined}
          action={employerPays ? { label: t('payments.buyTitle'), onClick: toTop } : undefined}
        />
      )}
      {ledger.data && ledger.data.rows.length > 0 && (
        <>
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {ledger.data.rows.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-base font-medium text-gray-900">
                    {t(KNOWN_REASONS.has(entry.reason) ? `payments.reason.${entry.reason}` : 'payments.reason.other')}
                  </p>
                  <p className="text-base text-gray-600">
                    {formatDate(entry.created_at, lang)} · {t('payments.balanceAfter', { count: entry.balance_after })}
                  </p>
                </div>
                <p className={cn('text-lg font-semibold', entry.delta > 0 ? 'text-green-700' : 'text-gray-900')}>
                  {entry.delta > 0 ? `+${entry.delta}` : `−${Math.abs(entry.delta)}`}
                </p>
              </li>
            ))}
          </ul>
          <Pager page={page} totalPages={totalPages} busy={ledger.isFetching} onPage={setPage} />
        </>
      )}
    </section>
  );
};
