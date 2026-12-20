import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SearchX, Send } from 'lucide-react';
import { Button, ButtonLink, EmptyState, ErrorState, PageHeader, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { useAuthStore } from '../store/authStore';
import { useJobSearch, type JobSearchFilters } from '../features/jobs/api';
import { JobFilters } from '../features/worker/components/JobFilters';
import { JobCard } from '../features/jobs/components/JobCard';

/** Filters a shared /jobs link can carry; the landing page search sends keyword and city. */
const URL_FILTERS = ['keyword', 'city', 'category'] as const;

export const PublicJobsPage: React.FC = () => {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const [resetKey, setResetKey] = useState(0);

  const filters = useMemo<JobSearchFilters>(() => {
    const next: JobSearchFilters = {};
    URL_FILTERS.forEach((name) => {
      const value = searchParams.get(name)?.trim();
      if (value) next[name] = value;
    });
    return next;
  }, [searchParams]);
  const [extra, setExtra] = useState<JobSearchFilters>({});
  const active = useMemo(() => ({ ...extra, ...filters }), [extra, filters]);
  const search = useJobSearch(active);
  const jobs = search.data?.pages.flatMap((p) => p.items) ?? [];

  const apply = (next: JobSearchFilters) => {
    const params = new URLSearchParams();
    URL_FILTERS.forEach((name) => {
      const value = next[name];
      if (typeof value === 'string' && value) params.set(name, value);
    });
    const rest = { ...next };
    URL_FILTERS.forEach((name) => delete rest[name]);
    setExtra(rest);
    setSearchParams(params, { replace: true });
  };

  const clear = () => {
    apply({});
    setResetKey((k) => k + 1);
  };

  const jobLink = (jobId: string) =>
    user ? `/worker/jobs/${jobId}` : `/auth/phone?next=${encodeURIComponent(`/worker/jobs/${jobId}`)}`;
  const canApply = !user || user.role === 'worker';

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('publicJobs.title')} subtitle={t('publicJobs.subtitle')} backTo="/" />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        <JobFilters key={resetKey} showKeyword initial={active} onApply={apply} />
        {search.isPending && <SkeletonList count={3} />}
        {search.isError && <ErrorState error={search.error} title={t('publicJobs.loadError')} onRetry={() => search.refetch()} />}
        {search.isSuccess && jobs.length === 0 && (
          <EmptyState
            icon={SearchX}
            title={t('publicJobs.empty')}
            description={t('publicJobs.emptyHint')}
            action={{ label: t('publicJobs.emptyAction'), onClick: clear }}
          />
        )}
        {jobs.map((job) => (
          <JobCard
            key={job.id}
            job={job}
            to={jobLink(job.id)}
            actions={
              canApply && (
                <ButtonLink to={jobLink(job.id)} size="lg" icon={<Send className="h-5 w-5" aria-hidden="true" />}>
                  {t('jobCard.apply')}
                </ButtonLink>
              )
            }
          />
        ))}
        {search.hasNextPage && (
          <Button variant="outline" size="lg" fullWidth loading={search.isFetchingNextPage} onClick={() => search.fetchNextPage()}>
            {t('jobSearch.loadMore')}
          </Button>
        )}
      </div>
    </div>
  );
};
