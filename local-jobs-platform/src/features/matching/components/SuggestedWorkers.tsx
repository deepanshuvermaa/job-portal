import React from 'react';
import { Users } from 'lucide-react';
import { Button, EmptyState, ErrorState, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { useSuggestedWorkers } from '../api';
import { SuggestedWorkerCard } from './SuggestedWorkerCard';

/** The employer's "Suggested workers" tab: the best-matching workers for one open job, best first. */
export const SuggestedWorkers: React.FC<{ jobId: string }> = ({ jobId }) => {
  const { t } = useI18n();
  const suggested = useSuggestedWorkers(jobId);
  const workers = (suggested.data?.pages ?? []).flatMap((page) => page.items);

  return (
    <div className="space-y-3">
      <p className="text-base text-gray-800">{t('matching.suggestedHint')}</p>
      <p className="text-base text-gray-700">{t('matching.suggestedPrivacy')}</p>
      {suggested.isPending && <SkeletonList count={3} />}
      {suggested.isError && <ErrorState error={suggested.error} title={t('matching.suggestedError')} onRetry={() => suggested.refetch()} />}
      {suggested.isSuccess && workers.length === 0 && (
        <EmptyState icon={Users} title={t('matching.suggestedEmpty')} description={t('matching.suggestedEmptyHint')} action={{ label: t('matching.suggestedEmptyAction'), to: '/employer/jobs' }} />
      )}
      {workers.map((worker) => (
        <SuggestedWorkerCard key={worker.user_id} jobId={jobId} worker={worker} />
      ))}
      {suggested.hasNextPage && (
        <Button variant="outline" fullWidth loading={suggested.isFetchingNextPage} onClick={() => suggested.fetchNextPage()}>
          {t('matching.loadMore')}
        </Button>
      )}
    </div>
  );
};
