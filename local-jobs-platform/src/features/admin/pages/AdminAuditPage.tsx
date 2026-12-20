import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScrollText } from 'lucide-react';
import { Button, Card, EmptyState, ErrorState, Input, Select, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate, formatTime } from '../../../shared/lib/format';
import { AdminPage } from '../components/AdminPage';
import { useAuditLog, type AuditEntry } from '../insight.api';

const ACTIONS = [
  'verify_worker', 'verify_employer', 'approve_job', 'reject_job', 'ban_user', 'unban_user', 'delete_user',
  'update_report', 'hide_review', 'show_review', 'employer_reverification_required',
  'worker_verification_resubmitted', 'employer_verification_resubmitted',
  'billing_employer_payments_enabled', 'billing_worker_payments_enabled', 'billing_free_active_job_limit',
] as const;

/** The two on/off payment switches read as "turned on" or "turned off" from the value they changed to. */
const SWITCH_LABELS: Record<string, [on: string, off: string]> = {
  billing_employer_payments_enabled: ['employerPaymentsOn', 'employerPaymentsOff'],
  billing_worker_payments_enabled: ['workerPaymentsOn', 'workerPaymentsOff'],
};

/** A short id such as "e-8" is still a 44 x 44 target (UX_PRINCIPLES), so the link has a minimum width too. */
const LINK = 'inline-flex min-h-[44px] min-w-[44px] items-center font-medium text-primary-700 underline';

const Entry: React.FC<{ entry: AuditEntry }> = ({ entry }) => {
  const { t, lang } = useI18n();
  const code = entry.details?.reason_code;
  const reason = entry.details?.reason ?? entry.details?.note ?? (code ? t(`rejectionReasons.${code}`) : null);
  const targetName = entry.target_name ?? entry.target_id;
  const isSetting = entry.target_type === 'setting';
  const switchLabel = SWITCH_LABELS[entry.action];
  const value = (v: unknown) => (typeof v === 'boolean' ? t(v ? 'adminAudit.valueOn' : 'adminAudit.valueOff') : v === null || v === undefined ? t('adminAudit.valueNone') : String(v));
  const hasChange = entry.details?.from !== undefined || entry.details?.to !== undefined;
  const label = switchLabel ? t(`adminAudit.${switchLabel[entry.details?.to === true ? 0 : 1]}`) : ACTIONS.some((a) => a === entry.action) ? t(`adminAudit.actions.${entry.action}`) : entry.action;
  return (
    <Card>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-base font-semibold text-gray-900">
          {label}
        </span>
        <span className="text-base text-gray-600">{formatDate(entry.created_at, lang)} {formatTime(entry.created_at, lang)}</span>
      </div>
      <p className="mt-1 text-base text-gray-700">
        {t('adminAudit.who')}: {entry.admin_id ? (entry.actor_name ?? entry.admin_id) : t('adminAudit.system')}
      </p>
      {entry.target_id && !isSetting && (
        <p className="text-base text-gray-700">
          {t('adminAudit.target')}:{' '}
          {entry.target_type === 'user' ? (
            <Link to={`/admin/users/${entry.target_id}`} className={LINK}>{targetName}</Link>
          ) : (
            <span className="break-words">{targetName}</span>
          )}
          <span className="ml-2 break-all text-base text-gray-500">{t('adminAudit.idLine', { id: entry.target_id })}</span>
        </p>
      )}
      {hasChange && <p className="text-base text-gray-700">{t('adminAudit.change', { from: value(entry.details?.from), to: value(entry.details?.to) })}</p>}
      {reason && <p className="text-base text-gray-700">{t('adminAudit.reason', { reason })}</p>}
    </Card>
  );
};

export const AdminAuditPage: React.FC = () => {
  const { t } = useI18n();
  const [draft, setDraft] = useState({ action: '', target: '' });
  const [filters, setFilters] = useState<{ action?: string; target_id?: string }>({});
  const log = useAuditLog(filters);
  const entries = log.data?.pages.flat() ?? [];

  return (
    <AdminPage title={t('adminAudit.title')} subtitle={t('adminAudit.subtitle')}>
      <Card className="mb-4">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            setFilters({ action: draft.action || undefined, target_id: draft.target.trim() || undefined });
          }}
        >
          <Select
            label={t('adminAudit.actionLabel')}
            value={draft.action}
            onChange={(e) => setDraft((d) => ({ ...d, action: e.target.value }))}
            options={[{ value: '', label: t('adminAudit.allActions') }, ...ACTIONS.map((a) => ({ value: a, label: t(`adminAudit.actions.${a}`) }))]}
          />
          <Input label={t('adminAudit.targetLabel')} placeholder={t('adminAudit.targetPlaceholder')} value={draft.target} onChange={(e) => setDraft((d) => ({ ...d, target: e.target.value }))} autoComplete="off" />
          <Button type="submit" className="shrink-0">{t('adminAudit.apply')}</Button>
        </form>
      </Card>
      <div className="space-y-3">
        {log.isPending && <SkeletonList count={4} />}
        {log.isError && <ErrorState error={log.error} title={t('adminAudit.loadError')} onRetry={() => log.refetch()} />}
        {log.isSuccess && entries.length === 0 && <EmptyState icon={ScrollText} title={t('adminAudit.empty')} description={t('adminAudit.emptyHint')} />}
        {entries.map((entry) => <Entry key={entry.id} entry={entry} />)}
        {log.hasNextPage && (
          <div className="text-center">
            <Button variant="outline" loading={log.isFetchingNextPage} onClick={() => log.fetchNextPage()}>{t('adminAudit.loadMore')}</Button>
          </div>
        )}
      </div>
    </AdminPage>
  );
};
