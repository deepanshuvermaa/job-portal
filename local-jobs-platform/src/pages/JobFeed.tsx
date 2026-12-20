import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { SearchX } from 'lucide-react';
import { Button, Chip, EmptyState, ErrorState, PageHeader, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { apiErrorMessage } from '../shared/lib/apiError';
import { updateSEO, SEO_PRESETS } from '../utils/seo';
import { useJobSearch, useRecommendedJobs, useSavedJobs, useSetJobSaved, type Job, type JobSearchFilters } from '../features/jobs/api';
import { useWorkerApplications } from '../features/applications/api';
import { useWorkerProfile } from '../features/worker/api';
import { JobFilters } from '../features/worker/components/JobFilters';
import { FeedJobCard } from '../features/worker/components/FeedJobCard';
import { InvitedJobs } from '../features/matching/components/InvitedJobs';

type Sort = 'recent' | 'pay' | 'match';
const SORTS: { value: Sort; key: string }[] = [
  { value: 'recent', key: 'jobSearch.sortRecent' },
  { value: 'pay', key: 'jobSearch.sortPay' },
  { value: 'match', key: 'jobSearch.sortMatch' },
];

const byPay = (a: Job, b: Job) => (b.salary_max ?? b.salary_min ?? 0) - (a.salary_max ?? a.salary_min ?? 0);

export const JobFeed: React.FC = () => {
  const { t, lang } = useI18n();
  // null until the worker searches: until then the feed uses the city from their profile.
  const [chosen, setChosen] = useState<JobSearchFilters | null>(null);
  const [sort, setSort] = useState<Sort>('recent');
  const profile = useWorkerProfile();
  const profileCity = profile.data?.city || undefined;
  // Until the worker searches, show jobs within 20 km of their profile city: near first is what they came for.
  const filters = useMemo<JobSearchFilters>(() => chosen ?? (profileCity ? { city: profileCity, radius_km: 20 } : {}), [chosen, profileCity]);
  const search = useJobSearch(filters, sort !== 'match' && (chosen !== null || !profile.isPending));
  const recommended = useRecommendedJobs(filters, sort === 'match' && (chosen !== null || !profile.isPending));
  const saved = useSavedJobs();
  const applications = useWorkerApplications();
  const setSaved = useSetJobSaved();

  useEffect(() => {
    updateSEO(SEO_PRESETS.jobSearch(filters.city || 'India', lang));
  }, [filters.city, lang]);

  const active = sort === 'match' ? recommended : search;
  const jobs = useMemo(() => {
    const list = (active.data?.pages ?? []).flatMap((p) => p.items);
    return sort === 'pay' ? [...list].sort(byPay) : list;
  }, [sort, active.data]);
  const savedIds = useMemo(() => new Set((saved.data?.items ?? []).map((s) => s.job_id)), [saved.data]);
  // Loaded pages only; an older application still shows on the job page, and applying twice is refused.
  const statusByJob = useMemo(() => new Map((applications.data?.items ?? []).map((a) => [a.job_id, a.status])), [applications.data]);

  const toggleSave = (jobId: string) => {
    const next = !savedIds.has(jobId);
    setSaved.mutate(
      { jobId, saved: next },
      {
        onSuccess: () => toast.success(t(next ? 'jobFeed.savedToast' : 'jobFeed.removedToast')),
        onError: (error) => toast.error(apiErrorMessage(error, t)),
      }
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('jobFeed.title')} subtitle={t('jobFeed.subtitle')} showBack={false} />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        <InvitedJobs />
        <JobFilters key={profileCity ?? ''} initial={filters} onApply={setChosen} />
        <div role="group" aria-label={t('jobSearch.sort')} className="flex flex-wrap items-center gap-2">
          <span className="text-base font-semibold text-gray-800">{t('jobSearch.sort')}</span>
          {SORTS.map((option) => (
            <Chip key={option.value} selected={sort === option.value} onToggle={() => setSort(option.value)}>
              {t(option.key)}
            </Chip>
          ))}
        </div>
        {active.isPending && <SkeletonList count={3} />}
        {active.isError && <ErrorState error={active.error} title={t('jobFeed.loadError')} onRetry={() => active.refetch()} />}
        {active.isSuccess && jobs.length === 0 && (
          <EmptyState icon={SearchX} title={t('jobFeed.empty')} description={t('jobFeed.emptyHint')} action={{ label: t('jobFeed.emptyAction'), to: '/worker/job-alerts' }} />
        )}
        {jobs.map((job) => (
          <FeedJobCard
            key={job.id}
            job={job}
            saved={savedIds.has(job.id)}
            saving={setSaved.isPending && setSaved.variables?.jobId === job.id}
            applicationStatus={statusByJob.get(job.id)}
            onToggleSave={() => toggleSave(job.id)}
          />
        ))}
        {active.hasNextPage && (
          <Button variant="outline" fullWidth loading={active.isFetchingNextPage} onClick={() => active.fetchNextPage()}>
            {t('jobSearch.loadMore')}
          </Button>
        )}
      </div>
    </div>
  );
};
