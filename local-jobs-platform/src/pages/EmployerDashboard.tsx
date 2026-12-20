import React from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, CalendarDays, ChevronRight, Coins, Plus, Search } from 'lucide-react';
import { ButtonLink, Card, EmptyState, ErrorState, PageHeader, Skeleton, SkeletonList, StatusBadge } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { employerJobCounts, useEmployerJobs } from '../features/jobs/api';
import { useEmployerProfile } from '../features/employer/api';
import { useCredits } from '../features/payments/api';
import { useBillingStatus } from '../features/payments/billingStatus';
import { ProfileCompletionCard } from '../features/profile/components/ProfileCompletionCard';
import { VerificationStatusNotice } from '../features/profile/components/VerificationStatusNotice';

const Stat: React.FC<{ label: string; value: React.ReactNode; to?: string; linkLabel?: string }> = ({ label, value, to, linkLabel }) => (
  <Card className="p-4">
    <p className="text-base text-gray-700">{label}</p>
    <div className="mt-1 text-2xl font-semibold text-gray-900">{value}</div>
    {to && linkLabel && (
      <Link to={to} className="mt-1 inline-flex min-h-[44px] items-center text-base font-semibold text-primary-700">
        {linkLabel}
      </Link>
    )}
  </Card>
);

const SHORTCUTS = [
  { to: '/employer/browse-workers', key: 'employerDashboard.findWorkers', icon: Search },
  { to: '/employer/interviews', key: 'employerDashboard.interviews', icon: CalendarDays },
  { to: '/employer/pricing', key: 'employerDashboard.plans', icon: Coins },
] as const;

export const EmployerDashboard: React.FC = () => {
  const { t } = useI18n();
  const jobs = useEmployerJobs();
  const profile = useEmployerProfile();
  const { employerPays } = useBillingStatus();
  const credits = useCredits(employerPays);
  const list = jobs.data?.items ?? [];
  // Over every job, not just the first page (CONTRACTS A38).
  const counts = employerJobCounts(jobs.data);
  const name = profile.data?.business_name;

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('employerDashboard.title')} showBack={false} />
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xl font-semibold text-gray-900">
            {name ? t('employerDashboard.greeting', { name }) : t('employerDashboard.greetingNoName')}
          </p>
          {profile.data?.verification_status && <StatusBadge kind="verification" status={profile.data.verification_status} size="sm" />}
        </div>

        <ButtonLink to="/employer/post-job" size="xl" fullWidth icon={<Plus className="h-5 w-5" aria-hidden="true" />}>
          {t('employerDashboard.postJob')}
        </ButtonLink>
        <VerificationStatusNotice kind="employer" profile={profile.data} />
        {profile.data && <ProfileCompletionCard kind="employer" completion={profile.data.completion} />}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label={t('employerDashboard.openJobs')} value={jobs.isPending ? <Skeleton className="h-7 w-10" /> : counts.open ?? 0} />
          <Stat label={t('employerDashboard.awaitingApproval')} value={jobs.isPending ? <Skeleton className="h-7 w-10" /> : counts.draft ?? 0} />
          {employerPays && (
            <Stat
              label={t('employerDashboard.creditsLeft')}
              value={credits.data ? credits.data.credits_remaining : <Skeleton className="h-7 w-10" />}
              to="/employer/pricing"
              linkLabel={t('employerDashboard.buyCredits')}
            />
          )}
        </div>

        <section aria-labelledby="recent-jobs">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="recent-jobs" className="text-lg font-semibold text-gray-900">{t('employerDashboard.recentJobs')}</h2>
            {list.length > 0 && (
              <Link to="/employer/jobs" className="inline-flex min-h-[44px] items-center text-base font-semibold text-primary-700">
                {t('employerDashboard.seeAll')}
              </Link>
            )}
          </div>
          {jobs.isPending && <SkeletonList count={2} />}
          {jobs.isError && <ErrorState compact error={jobs.error} title={t('employerDashboard.loadError')} onRetry={() => jobs.refetch()} />}
          {jobs.isSuccess && list.length === 0 && (
            <Card>
              <EmptyState icon={Briefcase} title={t('employerDashboard.noJobs')} description={t('employerDashboard.noJobsHint')} />
            </Card>
          )}
          <ul className="space-y-2">
            {list.slice(0, 5).map((job) => (
              <li key={job.id}>
                <Link
                  to={`/employer/jobs/${job.id}/applications`}
                  className="flex min-h-[64px] items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4 hover:border-primary-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-base font-semibold text-gray-900">{job.title}</span>
                    <span className="block text-base text-gray-700">{job.city}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <StatusBadge kind="job" status={job.status} size="sm" />
                    <ChevronRight className="h-5 w-5 text-gray-500" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="shortcuts">
          <h2 id="shortcuts" className="mb-2 text-lg font-semibold text-gray-900">{t('employerDashboard.quickLinks')}</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {SHORTCUTS.map(({ to, key, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                className="flex min-h-[56px] items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 text-base font-semibold text-gray-900 hover:border-primary-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              >
                <Icon className="h-5 w-5 text-primary-600" aria-hidden="true" />
                {t(key)}
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
