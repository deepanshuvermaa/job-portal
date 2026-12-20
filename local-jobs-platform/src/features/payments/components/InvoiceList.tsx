import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Download, FileText } from 'lucide-react';
import { Button, EmptyState, ErrorState, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { formatDate, formatINR } from '../../../shared/lib/format';
import { Pager } from './Pager';
import { HISTORY_PAGE_SIZE, useDownloadInvoice, useInvoices, type Invoice } from '../api';
import { useBillingStatus } from '../billingStatus';

const InvoiceRow: React.FC<{ invoice: Invoice; busy: boolean; onDownload: (invoice: Invoice) => void }> = ({ invoice, busy, onDownload }) => {
  const { t, lang } = useI18n();
  return (
    <li className="flex items-center justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="truncate text-base font-medium text-gray-900">{invoice.invoice_no}</p>
        <p className="text-base text-gray-600">
          {formatDate(invoice.issued_at, lang)} · {formatINR(invoice.total_paise / 100)}
        </p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        loading={busy}
        onClick={() => onDownload(invoice)}
        icon={<Download className="h-4 w-4" aria-hidden="true" />}
        aria-label={t('payments.invoiceDownloadLabel', { no: invoice.invoice_no })}
      >
        {t('payments.invoiceDownload')}
      </Button>
    </li>
  );
};

const toTop = () => window.scrollTo({ top: 0 });

/** GST invoices for every payment, newest first, each downloadable as a PDF. */
export const InvoiceList: React.FC = () => {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const invoices = useInvoices(page);
  const { employerPays, employerFree } = useBillingStatus();
  const download = useDownloadInvoice();
  const totalPages = Math.max(1, Math.ceil((invoices.data?.total ?? 0) / HISTORY_PAGE_SIZE));

  const onDownload = (invoice: Invoice) =>
    download.mutate(invoice, { onError: (error) => toast.error(apiErrorMessage(error, t)) });

  return (
    <section aria-labelledby="invoices-title">
      <h2 id="invoices-title" className="mb-3 text-lg font-semibold text-gray-900">
        {t('payments.invoicesTitle')}
      </h2>
      {invoices.isPending && <SkeletonList count={2} />}
      {invoices.isError && <ErrorState compact error={invoices.error} title={t('payments.invoicesError')} onRetry={() => invoices.refetch()} />}
      {invoices.data && invoices.data.rows.length === 0 && (
        <EmptyState
          icon={FileText}
          title={t('payments.invoicesEmpty')}
          description={employerPays ? t('payments.invoicesEmptyHint') : employerFree ? t('payments.invoicesEmptyFree') : undefined}
          action={employerPays ? { label: t('payments.buyTitle'), onClick: toTop } : undefined}
        />
      )}
      {invoices.data && invoices.data.rows.length > 0 && (
        <>
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {invoices.data.rows.map((invoice) => (
              <InvoiceRow
                key={invoice.id}
                invoice={invoice}
                busy={download.isPending && download.variables?.id === invoice.id}
                onDownload={onDownload}
              />
            ))}
          </ul>
          <Pager page={page} totalPages={totalPages} busy={invoices.isFetching} onPage={setPage} />
        </>
      )}
    </section>
  );
};
