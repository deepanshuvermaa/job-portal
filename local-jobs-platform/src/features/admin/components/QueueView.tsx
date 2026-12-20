import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { CheckCircle, Inbox, XCircle } from 'lucide-react';
import { Button, Card, EmptyState, ErrorState, SkeletonList, useConfirm } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useAdminMe, useCan, type AdminPermission } from '../api';
import { itemName, useDecideQueue, useQueue, type QueueName } from '../queues.api';
import { QueueItemBody } from './QueueItemBody';
import { RejectReasonModal, type RejectChoice } from './RejectReasonModal';
import { SlaBadge } from './SlaBadge';

/** Reports are handled by support too; the other queues need the permission to decide. */
/** How many names the confirmation lists before it says "+N more" (A21). */
const NAMES_SHOWN = 5;

const DECIDE_PERMISSION: Record<QueueName, AdminPermission> = {
  employer_verification: 'verification.decide',
  worker_id_check: 'verification.decide',
  flagged_jobs: 'jobs.moderate',
  reports: 'reports.handle',
};

export const QueueView: React.FC<{ queue: QueueName }> = ({ queue }) => {
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const canDecide = useCan(DECIDE_PERMISSION[queue]);
  const roleKnown = useAdminMe().isSuccess;
  const list = useQueue(queue);
  const decide = useDecideQueue(queue);
  const [selected, setSelected] = useState<string[]>([]);
  const [rejecting, setRejecting] = useState<string[] | null>(null);
  const items = list.data?.pages.flat() ?? [];
  const isReport = queue === 'reports';
  /** Reports are resolved or dismissed and live jobs are marked checked or taken down, so their buttons say so. */
  const variant = isReport ? 'Report' : queue === 'flagged_jobs' ? 'Job' : '';

  const run = (ids: string[], decision: 'approve' | 'reject', choice: RejectChoice = {}) =>
    decide.mutate(
      { ids, decision, ...(choice.code ? { reason_code: choice.code } : {}), ...(choice.note ? { reason: choice.note } : {}) },
      {
        onSuccess: ({ decided, skipped, blocked }) => {
          if (decided.length > 0) toast.success(t('adminQueues.decided', { count: decided.length }));
          if (skipped.length > 0) toast(t(skipped.length === 1 ? 'adminQueues.skippedOne' : 'adminQueues.skippedMany', { count: skipped.length }));
          if (blocked.length > 0) toast.error(t('adminQueues.blocked', { count: blocked.length }));
          setSelected([]);
          setRejecting(null);
        },
        onError: (error) => toast.error(apiErrorMessage(error, t)),
      }
    );

  /** The people or items a bulk decision touches, so a wide "select all" is not decided blind. */
  const namesOf = (ids: string[]) => {
    const names = items.filter((item) => ids.includes(item.id)).map((item) => itemName(queue, item));
    const more = names.length - NAMES_SHOWN;
    const shown = names.slice(0, NAMES_SHOWN).join(', ');
    return more > 0 ? `${shown} ${t('adminQueues.moreNames', { count: more })}` : shown;
  };

  const approve = async (ids: string[]) => {
    const ok = await confirmAction({
      title: t(`adminQueues.approve${variant}Count`, { count: ids.length }),
      message: `${t('adminQueues.confirmNames', { names: namesOf(ids) })} ${t('adminQueues.confirmBody')}`,
      confirmLabel: t(`adminQueues.approve${variant}`),
    });
    if (ok) run(ids, 'approve');
  };

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allSelected = items.length > 0 && selected.length === items.length;

  if (list.isPending) return <SkeletonList count={3} />;
  if (list.isError) return <ErrorState error={list.error} title={t('adminQueues.loadError')} onRetry={() => list.refetch()} />;
  if (items.length === 0) {
    return <EmptyState icon={Inbox} title={t('adminQueues.empty')} description={t('adminQueues.emptyHint')} action={{ label: t('adminQueues.emptyAction'), to: '/admin/users' }} />;
  }

  return (
    <div className="space-y-3">
      {!canDecide && roleKnown && <p className="rounded-lg bg-gray-100 px-4 py-3 text-base text-gray-800">{t('adminAccess.viewOnly')}</p>}
      {canDecide && (
        <label className="flex min-h-[44px] items-center gap-3 text-base font-medium text-gray-800">
          <input
            type="checkbox"
            className="h-6 w-6 rounded border-gray-400"
            checked={allSelected}
            onChange={() => setSelected(allSelected ? [] : items.map((i) => i.id))}
          />
          {t('adminQueues.selectAll')}
        </label>
      )}
      {items.map((item) => (
        <Card key={item.id}>
          <div className="flex items-start gap-3">
            {canDecide && (
              <label className="-m-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                <input
                  type="checkbox"
                  className="h-6 w-6 rounded border-gray-400"
                  aria-label={t('adminQueues.selectItem', { name: itemName(queue, item) })}
                  checked={selected.includes(item.id)}
                  onChange={() => toggle(item.id)}
                />
              </label>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="mb-1"><SlaBadge hours={item.age_hours} sla={item.sla} /></div>
              <QueueItemBody queue={queue} item={item} />
              {canDecide && (
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button size="sm" onClick={() => approve([item.id])} icon={<CheckCircle className="h-4 w-4" aria-hidden="true" />}>
                    {t(`adminQueues.approve${variant}`)}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setRejecting([item.id])} icon={<XCircle className="h-4 w-4" aria-hidden="true" />}>
                    {t(`adminQueues.reject${variant}`)}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </Card>
      ))}
      {list.hasNextPage && (
        <div className="text-center">
          <Button variant="outline" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>{t('adminQueues.loadMore')}</Button>
        </div>
      )}
      {selected.length > 0 && (
        <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-gray-200 bg-white px-4 py-3 shadow-lg">
          <span className="text-base font-semibold text-gray-900">{t('adminQueues.selected', { count: selected.length })}</span>
          <Button size="lg" onClick={() => approve(selected)}>
            {t(`adminQueues.approve${variant}Count`, { count: selected.length })}
          </Button>
          <Button size="lg" variant="outline" onClick={() => setRejecting(selected)}>
            {t(`adminQueues.reject${variant}Count`, { count: selected.length })}
          </Button>
        </div>
      )}
      {rejecting && (
        <RejectReasonModal target={queue} count={rejecting.length} busy={decide.isPending} onClose={() => setRejecting(null)} onConfirm={(choice) => run(rejecting, 'reject', choice)} />
      )}
    </div>
  );
};
