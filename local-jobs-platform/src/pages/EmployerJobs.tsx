import React from 'react';

import toast from 'react-hot-toast';
import { Briefcase, Plus } from 'lucide-react';
import { ButtonLink, EmptyState, ErrorState, LoadMore, PageHeader, SkeletonList, useConfirm } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { apiErrorMessage } from '../shared/lib/apiError';
import { useEmployerJobs, type Job } from '../features/jobs/api';
import { useJobStatusAction, type JobStatusAction } from '../features/employer/api';
import { EmployerJobCard } from '../features/employer/components/EmployerJobCard';

const DONE_KEY: Record<JobStatusAction, string> = {
  close: 'employerJobs.closed',
  reopen: 'employerJobs.reopened',
  extend: 'employerJobs.extended',
};

export const EmployerJobs: React.FC = () => {
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const jobs = useEmployerJobs();
  const statusAction = useJobStatusAction();
  const list = jobs.data?.items ?? [];

  const runAction = async (job: Job, action: JobStatusAction) => {
    if (action === 'close') {
      const ok = await confirmAction({
        title: t('employerJobs.confirmCloseTitle', { title: job.title }),
        message: t('employerJobs.confirmCloseBody'),
        confirmLabel: t('employerJobs.close'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    statusAction.mutate(
      { jobId: job.id, action },
      { onSuccess: () => toast.success(t(DONE_KEY[action])), onError: (error) => toast.error(apiErrorMessage(error, t)) }
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader
        title={t('employerJobs.title')}
        showBack={false}
        actions={
          <ButtonLink to="/employer/post-job" size="sm" icon={<Plus className="h-4 w-4" aria-hidden="true" />}>
            {t('employerJobs.postJob')}
          </ButtonLink>
        }
      />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {jobs.isPending && <SkeletonList count={3} />}
        {jobs.isError && !jobs.data && <ErrorState error={jobs.error} title={t('employerJobs.loadError')} onRetry={() => jobs.refetch()} />}
        {jobs.isSuccess && list.length === 0 && (
          <EmptyState
            icon={Briefcase}
            title={t('employerJobs.empty')}
            description={t('employerJobs.emptyHint')}
            action={{ label: t('employerJobs.postJob'), to: '/employer/post-job' }}
          />
        )}
        {list.map((job) => (
          <EmployerJobCard
            key={job.id}
            job={job}
            busy={statusAction.isPending && statusAction.variables?.jobId === job.id}
            onAction={(action) => runAction(job, action)}
          />
        ))}
        <LoadMore query={jobs} />
      </div>
    </div>
  );
};
