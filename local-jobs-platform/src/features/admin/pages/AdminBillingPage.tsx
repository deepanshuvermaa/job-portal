import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ShieldOff, X } from 'lucide-react';
import { Button, Card, ErrorState, Input, SkeletonList, useConfirm } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate, formatTime } from '../../../shared/lib/format';
import { apiErrorMessage, getApiErrorCode } from '../../../shared/lib/apiError';
import { AdminPage } from '../components/AdminPage';
import { BillingSwitch } from '../components/BillingSwitch';
import { useAdminBilling, useUpdateBilling, type AdminBilling } from '../billing.api';

/** Mock mode exists only outside production, where missing keys are expected, so it reads as fine and never as red. */
const Ready: React.FC<{ ok: boolean; mock: boolean; okText: string; mockText: string; missingText: string }> = ({ ok, mock, okText, mockText, missingText }) => {
  const fine = ok || mock;
  return (
    <li className="flex items-start gap-2 text-base text-gray-900">
      {fine ? <Check className="mt-0.5 h-5 w-5 shrink-0 text-green-700" aria-hidden="true" /> : <X className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />}
      <span className={fine ? undefined : 'text-red-800'}>{ok ? okText : mock ? mockText : missingText}</span>
    </li>
  );
};

const Readiness: React.FC<{ data: AdminBilling }> = ({ data }) => {
  const { t } = useI18n();
  const { razorpay_keys, webhook_secret, mock } = data.readiness;
  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-900">{t('adminBilling.readinessTitle')}</h2>
      <ul className="mt-3 space-y-2">
        <Ready ok={razorpay_keys} mock={mock} okText={t('adminBilling.keysOk')} mockText={t('adminBilling.mockOk')} missingText={t('adminBilling.keysMissing')} />
        <Ready ok={webhook_secret} mock={mock} okText={t('adminBilling.webhookOk')} mockText={t('adminBilling.mockOk')} missingText={t('adminBilling.webhookMissing')} />
      </ul>
      {mock && <p className="mt-3 text-base text-gray-700">{t('adminBilling.mockNote')}</p>}
    </Card>
  );
};

/** A role without billing.manage can still open the URL; tell them so instead of offering a retry that cannot work. */
const NoAccess: React.FC = () => {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-md space-y-3 py-12 text-center">
      <ShieldOff className="mx-auto h-12 w-12 text-gray-500" aria-hidden="true" />
      <h2 className="text-xl font-semibold text-gray-900">{t('adminBilling.noAccessTitle')}</h2>
      <p className="text-base text-gray-700">{t('adminBilling.noAccessBody')}</p>
    </div>
  );
};

const Impact: React.FC<{ data: AdminBilling }> = ({ data }) => {
  const { t } = useI18n();
  const { employers_total, employers_with_zero_credits, active_paid_subscriptions } = data.impact;
  const rows = [
    [t('adminBilling.employers'), employers_total],
    [t('adminBilling.zeroCredits'), employers_with_zero_credits],
    [t('adminBilling.paidPlans'), active_paid_subscriptions],
  ] as const;
  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-900">{t('adminBilling.impactTitle')}</h2>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-base text-gray-700">{label}</dt>
            <dd className="text-2xl font-semibold text-gray-900">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
};

const LimitForm: React.FC<{ current: number; base: number; saving: boolean; onSave: (limit: number) => void }> = ({ current, base, saving, onSave }) => {
  const { t } = useI18n();
  const [draft, setDraft] = useState(String(current));
  const value = Number(draft);
  const valid = Number.isInteger(value) && value >= 1 && value <= 100;
  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-900">{t('adminBilling.limitTitle')}</h2>
      <form
        className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && value !== current) onSave(value);
        }}
      >
        <Input
          label={t('adminBilling.limitLabel')}
          helperText={t('adminBilling.limitHint', { base })}
          inputMode="numeric"
          value={draft}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
          error={valid ? undefined : t('adminBilling.limitInvalid')}
        />
        {/* Primary only while there is something to save: a disabled primary breaks the UX bar. */}
        <Button type="submit" size="lg" variant={valid && value !== current ? 'primary' : 'secondary'} loading={saving} disabled={!valid || value === current}>{t('adminBilling.limitSave')}</Button>
      </form>
    </Card>
  );
};

export const AdminBillingPage: React.FC = () => {
  const { t, lang } = useI18n();
  const confirmAction = useConfirm();
  const billing = useAdminBilling();
  const update = useUpdateBilling();
  const data = billing.data;

  const save = (changes: Parameters<typeof update.mutate>[0]) =>
    update.mutate(changes, { onSuccess: () => toast.success(t('adminBilling.saved')), onError: (error) => toast.error(apiErrorMessage(error, t)) });

  const toggleEmployers = async (next: boolean) => {
    const zero = data?.impact.employers_with_zero_credits ?? 0;
    const ok = await confirmAction(
      next
        ? { title: t('adminBilling.confirmOnTitle'), message: zero === 1 ? t('adminBilling.confirmOnBodyOne') : t('adminBilling.confirmOnBody', { count: zero }), confirmLabel: t('adminBilling.confirmOnLabel') }
        : { title: t('adminBilling.confirmOffTitle'), message: t('adminBilling.confirmOffBody'), confirmLabel: t('adminBilling.confirmOffLabel') }
    );
    if (ok) save({ employer_payments_enabled: next });
  };

  return (
    <AdminPage title={t('adminBilling.title')} subtitle={t('adminBilling.subtitle')}>
      {billing.isPending && <SkeletonList count={3} />}
      {billing.isError && (getApiErrorCode(billing.error) === 'FORBIDDEN' ? <NoAccess /> : <ErrorState error={billing.error} title={t('adminBilling.loadError')} onRetry={() => billing.refetch()} />)}
      {data && (
        <div className="space-y-4">
          <Card>
            <div className="space-y-5">
              <BillingSwitch
                label={t('adminBilling.employerSwitch')}
                hint={t(data.settings.employer_payments_enabled ? 'adminBilling.employerOnHint' : 'adminBilling.employerOffHint')}
                checked={data.settings.employer_payments_enabled}
                stateLabel={t(data.settings.employer_payments_enabled ? 'adminBilling.on' : 'adminBilling.off')}
                disabled={update.isPending}
                onChange={toggleEmployers}
              />
              <BillingSwitch
                label={t('adminBilling.workerSwitch')}
                hint={t('adminBilling.workerHint')}
                checked={data.settings.worker_payments_enabled}
                stateLabel={t(data.settings.worker_payments_enabled ? 'adminBilling.on' : 'adminBilling.off')}
                disabled={update.isPending}
                onChange={(next) => save({ worker_payments_enabled: next })}
              />
            </div>
            <p className="mt-4 border-t border-gray-200 pt-3 text-base text-gray-700">
              {data.updated_at && data.updated_by_name
                ? t('adminBilling.lastChanged', { name: data.updated_by_name, date: `${formatDate(data.updated_at, lang)} ${formatTime(data.updated_at, lang)}` })
                : t('adminBilling.neverChanged')}
            </p>
          </Card>
          <LimitForm key={data.settings.free_active_job_limit} current={data.settings.free_active_job_limit} base={data.base_job_limit ?? 3} saving={update.isPending} onSave={(limit) => save({ free_active_job_limit: limit })} />
          <Readiness data={data} />
          <Impact data={data} />
        </div>
      )}
    </AdminPage>
  );
};
