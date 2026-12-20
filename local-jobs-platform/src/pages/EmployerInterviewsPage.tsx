import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { CalendarDays } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader, SkeletonList, useConfirm } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { apiErrorMessage } from '../shared/lib/apiError';
import { cn } from '../shared/lib/cn';
import { useMyInterviews, useReportNoShow, useUpdateInterviewStatus, type Interview, type InterviewStatus } from '../features/interviews/api';
import { noShowMessageKey } from '../features/interviews/noShowMessage';
import { InterviewCard, type Outcome } from '../features/interviews/components/InterviewCard';
import { useCredits } from '../features/payments/api';
import { useBillingStatus } from '../features/payments/billingStatus';

type Tab = 'upcoming' | 'done' | 'cancelled';

const TAB_STATUSES: Record<Tab, InterviewStatus[]> = {
  upcoming: ['scheduled'],
  done: ['completed', 'no-show'],
  cancelled: ['cancelled'],
};
const TAB_LABEL: Record<Tab, string> = { upcoming: 'interviews.tabUpcoming', done: 'interviews.tabDone', cancelled: 'interviews.tabCancelled' };
const TAB_EMPTY: Record<Tab, string> = { upcoming: 'interviews.emptyUpcoming', done: 'interviews.emptyDone', cancelled: 'interviews.emptyCancelled' };

export const EmployerInterviewsPage: React.FC = () => {
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const interviews = useMyInterviews();
  const { employerPays } = useBillingStatus();
  const credits = useCredits(employerPays);
  const update = useUpdateInterviewStatus();
  const noShow = useReportNoShow();
  const [tab, setTab] = useState<Tab>('upcoming');

  const visible = (interviews.data ?? []).filter((i) => TAB_STATUSES[tab].includes(i.status));

  const recordOutcome = async (interview: Interview, outcome: Outcome) => {
    if (outcome !== 'completed') {
      const cancel = outcome === 'cancelled';
      const ok = await confirmAction({
        title: t(cancel ? 'interviews.confirmCancelTitle' : 'interviews.confirmNoShowTitle'),
        message: t(cancel ? (employerPays ? 'interviews.confirmCancelBody' : 'interviews.confirmCancelBodyFree') : employerPays ? 'interviews.confirmNoShowBody' : 'interviews.confirmNoShowBodyFree'),
        confirmLabel: t(cancel ? 'interviews.cancel' : 'interviews.markNoShow'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    const onError = (error: unknown) => toast.error(apiErrorMessage(error, t));
    if (outcome === 'no-show') {
      noShow.mutate(interview.id, { onSuccess: outcome => toast.success(t(noShowMessageKey(outcome, employerPays))), onError });
      return;
    }
    update.mutate({ id: interview.id, status: outcome }, { onSuccess: () => toast.success(t('interviews.updated')), onError });
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader
        title={t('interviews.pageTitle')}
        subtitle={employerPays && credits.data ? t('interviews.creditsLeft', { count: credits.data.credits_remaining }) : t('interviews.pageSubtitle')}
        backTo="/employer/dashboard"
      />
      <div className="max-w-3xl mx-auto px-4 py-4">
        <div role="tablist" aria-label={t('interviews.pageTitle')} className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1">
          {(Object.keys(TAB_STATUSES) as Tab[]).map((key) => (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                'min-h-[44px] rounded-lg text-base font-semibold',
                tab === key ? 'bg-white text-primary-700 shadow-sm' : 'text-gray-700'
              )}
            >
              {t(TAB_LABEL[key])}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="space-y-4">
          {interviews.isPending && <SkeletonList count={3} />}
          {interviews.isError && <ErrorState error={interviews.error} title={t('interviews.loadError')} onRetry={() => interviews.refetch()} />}
          {interviews.isSuccess && visible.length === 0 && (
            <EmptyState icon={CalendarDays} title={t(TAB_EMPTY[tab])} description={t('interviews.emptyHint')} action={{ label: t('interviews.emptyAction'), to: '/employer/jobs' }} />
          )}
          {visible.map((interview) => (
            <InterviewCard
              key={interview.id}
              interview={interview}
              busy={(update.isPending && update.variables?.id === interview.id) || (noShow.isPending && noShow.variables === interview.id)}
              onOutcome={(status) => recordOutcome(interview, status)}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
