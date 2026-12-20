import React from 'react';

import toast from 'react-hot-toast';
import { Bookmark, Eye, Trash2 } from 'lucide-react';
import { Button, ButtonLink, Card, EmptyState, ErrorState, LoadMore, PageHeader, SkeletonList, StatusBadge } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { apiErrorMessage } from '../shared/lib/apiError';
import { formatRelativeTime } from '../shared/lib/format';
import { useSavedJobs, useSetJobSaved } from '../features/jobs/api';
import { JobCard } from '../features/jobs/components/JobCard';

export const SavedJobs: React.FC = () => {
  const { t, lang } = useI18n();
  const saved = useSavedJobs();
  const setSaved = useSetJobSaved();
  const items = saved.data?.items ?? [];

  const remove = (jobId: string) =>
    setSaved.mutate(
      { jobId, saved: false },
      {
        onSuccess: () => toast.success(t('jobFeed.removedToast')),
        onError: (error) => toast.error(apiErrorMessage(error, t)),
      }
    );

  const removeButton = (jobId: string) => (
    <Button
      variant="outline"
      fullWidth
      loading={setSaved.isPending && setSaved.variables?.jobId === jobId}
      onClick={() => remove(jobId)}
      icon={<Trash2 className="h-5 w-5" aria-hidden="true" />}
    >
      {t('savedJobs.remove')}
    </Button>
  );

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('savedJobs.title')} subtitle={t('savedJobs.subtitle')} showBack={false} />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {saved.isPending && <SkeletonList count={3} />}
        {saved.isError && !saved.data && <ErrorState error={saved.error} title={t('savedJobs.loadError')} onRetry={() => saved.refetch()} />}
        {saved.isSuccess && items.length === 0 && (
          <EmptyState icon={Bookmark} title={t('savedJobs.empty')} description={t('savedJobs.emptyHint')} action={{ label: t('savedJobs.emptyAction'), to: '/worker/jobs' }} />
        )}
        {items.map((item) =>
          item.job ? (
            <JobCard
              key={item.id}
              job={item.job}
              to={`/worker/jobs/${item.job.id}`}
              badges={item.job.status && item.job.status !== 'open' ? <StatusBadge kind="job" status={item.job.status} size="sm" /> : undefined}
              meta={
                item.job.status && item.job.status !== 'open'
                  ? t('savedJobs.closedHint')
                  : t('savedJobs.savedOn', { when: formatRelativeTime(item.created_at, lang) })
              }
              actions={
                <>
                  <ButtonLink to={`/worker/jobs/${item.job_id}`} fullWidth icon={<Eye className="h-5 w-5" aria-hidden="true" />}>
                    {t('jobCard.viewJob')}
                  </ButtonLink>
                  {removeButton(item.job_id)}
                </>
              }
            />
          ) : (
            <Card key={item.id}>
              <p className="text-base text-gray-700">{t('savedJobs.unavailable')}</p>
              <div className="mt-3">{removeButton(item.job_id)}</div>
            </Card>
          )
        )}
        <LoadMore query={saved} />
      </div>
    </div>
  );
};
