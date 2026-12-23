import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SearchX } from 'lucide-react';
import { Button, EmptyState, ErrorState, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { useDocumentTitle } from '../shared/lib/useDocumentTitle';
import { useAuthStore } from '../store/authStore';
import { useJobSearch, type JobSearchFilters } from '../features/jobs/api';
import { JobFilters } from '../features/worker/components/JobFilters';
import { ListingJob } from '../features/seo/components/ListingJob';
import { applyPath } from '../features/seo/applyPath';
import { PublicHeader } from '../components/landing/PublicHeader';
import { SEOFooter } from '../components/landing/SEOFooter';

/** Filters a shared /jobs link can carry; the landing page search sends keyword and city. */
const URL_FILTERS = ['keyword', 'city', 'category'] as const;

export const PublicJobsPage: React.FC = () => {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => (s.isAuthenticated ? s.user?.role : undefined));
  const [resetKey, setResetKey] = useState(0);
  useDocumentTitle(t('publicJobs.title'));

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

  return (
    <div className="min-h-screen bg-gray-50">
      <PublicHeader />
      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900 sm:text-3xl">{t('publicJobs.title')}</h1>
        <p className="mt-1 text-base text-gray-700">{t('publicJobs.subtitle')}</p>
        <div className="mt-5 grid gap-4 lg:grid-cols-[22rem_1fr] lg:items-start lg:gap-8">
          <div className="lg:sticky lg:top-20">
            <JobFilters key={resetKey} showKeyword initial={active} onApply={apply} />
          </div>
          <div className="min-w-0 space-y-4">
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
              <ListingJob key={job.id} job={job} apply={applyPath(role, job.id)} />
            ))}
            {search.hasNextPage && (
              <Button variant="outline" size="lg" fullWidth loading={search.isFetchingNextPage} onClick={() => search.fetchNextPage()}>
                {t('jobSearch.loadMore')}
              </Button>
            )}
          </div>
        </div>
      </main>
      <SEOFooter />
    </div>
  );
};
