import React from 'react';
import toast from 'react-hot-toast';
import { FileText } from 'lucide-react';
import { EmptyState, ErrorState, LoadMore, PageHeader, SkeletonList, useConfirm } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { apiErrorMessage } from '../shared/lib/apiError';
import { useWithdrawApplication, useWorkerApplications, type WorkerApplication } from '../features/applications/api';
import { ApplicationCard } from '../features/worker/components/ApplicationCard';
import { WorkerInterviews } from '../features/interviews/components/WorkerInterviews';
import { ReviewPromptSheet } from '../features/applications/components/ReviewPromptSheet';

export const WorkerApplications: React.FC = () => {
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const applications = useWorkerApplications();
  const withdraw = useWithdrawApplication();
  const items = applications.data?.items ?? [];

  const askWithdraw = async (application: WorkerApplication) => {
    const ok = await confirmAction({
      title: t('myApplications.confirmWithdrawTitle', { job: application.jobs?.title || t('myApplications.job') }),
      message: t('myApplications.confirmWithdrawBody'),
      confirmLabel: t('myApplications.withdraw'),
      tone: 'danger',
    });
    if (!ok) return;
    withdraw.mutate(application.id, {
      onSuccess: () => toast.success(t('myApplications.withdrawn')),
      onError: (error) => toast.error(apiErrorMessage(error, t)),
    });
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('myApplications.title')} subtitle={t('myApplications.subtitle')} showBack={false} />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        <WorkerInterviews />
        {applications.isPending && <SkeletonList count={3} />}
        {applications.isError && !applications.data && (
          <ErrorState error={applications.error} title={t('myApplications.loadError')} onRetry={() => applications.refetch()} />
        )}
        {applications.isSuccess && items.length === 0 && (
          <EmptyState icon={FileText} title={t('myApplications.empty')} description={t('myApplications.emptyHint')} action={{ label: t('myApplications.emptyAction'), to: '/worker/jobs' }} />
        )}
        {items.map((application) => (
          <ApplicationCard
            key={application.id}
            application={application}
            withdrawing={withdraw.isPending && withdraw.variables === application.id}
            onWithdraw={() => askWithdraw(application)}
          />
        ))}
        <LoadMore query={applications} />
      </div>
      <ReviewPromptSheet />
    </div>
  );
};
