import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Plus, Users } from 'lucide-react';
import { EmptyState, ErrorState, LoadMore, PageHeader, SkeletonList, StatusBadge } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { useEmployerJobs } from '../features/jobs/api';

interface EmployerJobRow {
  id: string;
  title: string;
  status?: string;
  applications_count?: number;
}

/** The Applicants tab: applicants live per job, so this is the way in from the bottom nav. */
export const EmployerApplicantsPage: React.FC = () => {
  const { t } = useI18n();
  const jobs = useEmployerJobs();
  const rows = ((jobs.data?.items ?? []) as EmployerJobRow[]).slice().sort((a, b) => (b.applications_count ?? 0) - (a.applications_count ?? 0));

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('applicantsHub.title')} subtitle={t('applicantsHub.subtitle')} showBack={false} />
      <div className="mx-auto max-w-3xl px-4 py-4">
        {jobs.isPending && <SkeletonList count={3} />}
        {jobs.isError && !jobs.data && <ErrorState error={jobs.error} title={t('applicantsHub.loadError')} onRetry={() => jobs.refetch()} />}
        {jobs.isSuccess && rows.length === 0 && (
          <EmptyState
            icon={Users}
            title={t('applicantsHub.empty')}
            description={t('applicantsHub.emptyHint')}
            action={{ label: t('applicantsHub.emptyAction'), to: '/employer/post-job', icon: <Plus className="h-5 w-5" aria-hidden="true" /> }}
          />
        )}
        <ul className="space-y-3">
          {rows.map((job) => (
            <li key={job.id}>
              <Link
                to={`/employer/jobs/${job.id}/applications`}
                className="flex min-h-[64px] items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4 hover:border-primary-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              >
                <span className="min-w-0">
                  <span className="block truncate text-lg font-semibold text-gray-900">{job.title}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-base text-gray-700">
                    <StatusBadge kind="job" status={job.status} size="sm" />
                    {t('applicantsHub.count', { count: job.applications_count ?? 0 })}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-base font-semibold text-primary-700">
                  {t('applicantsHub.view')}
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-3">
          <LoadMore query={jobs} />
        </div>
      </div>
    </div>
  );
};
