import React from 'react';
import { useParams } from 'react-router-dom';
import { Eye, Percent, Users } from 'lucide-react';
import { ButtonLink, Card, ErrorState, PageHeader, SkeletonList, StatusBadge } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { formatDate } from '../shared/lib/format';
import { WORK_TYPES } from '../utils/constants';
import { optionLabel } from '../features/jobs/optionLabel';
import { useJobAnalytics, type JobAnalytics as Analytics } from '../features/employer/api';

const STAGES = ['pending', 'shortlisted', 'hired', 'rejected', 'withdrawn'] as const;

const StatCard: React.FC<{ icon: React.ReactNode; label: string; value: React.ReactNode }> = ({ icon, label, value }) => (
  <Card className="p-4">
    <div className="flex items-center gap-3">
      <span className="rounded-lg bg-primary-50 p-2 text-primary-700" aria-hidden="true">{icon}</span>
      <div>
        <p className="text-base text-gray-700">{label}</p>
        <p className="text-2xl font-semibold text-gray-900">{value}</p>
      </div>
    </div>
  </Card>
);

const Detail: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <dt className="text-base text-gray-600">{label}</dt>
    <dd className="text-base font-medium text-gray-900">{children}</dd>
  </div>
);

const AnalyticsBody: React.FC<{ data: Analytics }> = ({ data }) => {
  const { t, lang } = useI18n();
  const { job, applicationStats, totalApplications, totalViews } = data;
  const rate = totalViews > 0 ? `${((totalApplications / totalViews) * 100).toFixed(1)}%` : '0%';
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard icon={<Eye className="h-5 w-5" />} label={t('jobAnalytics.views')} value={totalViews} />
        <StatCard icon={<Users className="h-5 w-5" />} label={t('jobAnalytics.applications')} value={totalApplications} />
        <StatCard icon={<Percent className="h-5 w-5" />} label={t('jobAnalytics.applyRate')} value={rate} />
      </div>
      <Card>
        <h2 className="text-lg font-semibold text-gray-900">{t('jobAnalytics.breakdown')}</h2>
        <ul className="mt-3 divide-y divide-gray-100">
          {STAGES.map((stage) => (
            <li key={stage} className="flex items-center justify-between py-2">
              <StatusBadge kind="application" status={stage} />
              <span className="text-lg font-semibold text-gray-900">{applicationStats[stage] ?? 0}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold text-gray-900">{t('jobAnalytics.details')}</h2>
        <dl className="mt-3 grid grid-cols-2 gap-4">
          <Detail label={t('jobAnalytics.status')}><StatusBadge kind="job" status={job.status} size="sm" /></Detail>
          {job.created_at && <Detail label={t('jobAnalytics.postedOn')}>{formatDate(job.created_at, lang)}</Detail>}
          {job.city && <Detail label={t('jobAnalytics.city')}>{job.city}</Detail>}
          {job.employment_type && <Detail label={t('jobAnalytics.workType')}>{optionLabel(WORK_TYPES, job.employment_type, lang)}</Detail>}
          {job.expiry_date && <Detail label={t('jobAnalytics.expiresOn')}>{formatDate(job.expiry_date, lang)}</Detail>}
          {job.vacancies ? <Detail label={t('jobAnalytics.vacancies')}>{job.vacancies}</Detail> : null}
        </dl>
      </Card>
    </>
  );
};

export const JobAnalytics: React.FC = () => {
  const { jobId } = useParams<{ jobId: string }>();
  const { t } = useI18n();
  const analytics = useJobAnalytics(jobId);

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={analytics.data?.job.title ?? t('jobAnalytics.title')} subtitle={t('jobAnalytics.title')} backTo="/employer/jobs" />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {analytics.isPending && <SkeletonList count={3} />}
        {analytics.isError && <ErrorState error={analytics.error} title={t('jobAnalytics.loadError')} onRetry={() => analytics.refetch()} />}
        {analytics.data && (
          <>
            <AnalyticsBody data={analytics.data} />
            <ButtonLink to={`/employer/jobs/${jobId}/applications`} size="xl" fullWidth icon={<Users className="h-5 w-5" aria-hidden="true" />}>
              {t('jobAnalytics.viewApplicants')}
            </ButtonLink>
          </>
        )}
      </div>
    </div>
  );
};
