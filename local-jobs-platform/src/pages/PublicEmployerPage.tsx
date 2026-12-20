import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { Briefcase, Building2, MapPin, SearchX } from 'lucide-react';
import { Card, EmptyState, ErrorState, PageHeader, SkeletonList, StatusBadge } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { formatSalary } from '../shared/lib/format';
import { getApiErrorCode } from '../shared/lib/apiError';
import { RatingStars } from '../components/shared/RatingStars';
import { usePublicEmployer, type PublicEmployer } from '../features/profiles/api';
import { ReportLink } from '../features/profiles/components/ReportLink';
import { sizedImageUrl } from '../shared/lib/imageUrl';

const EmployerSummary: React.FC<{ profile: PublicEmployer['profile']; employerId: string }> = ({ profile, employerId }) => {
  const { t } = useI18n();
  return (
    <Card>
      <div className="flex items-start gap-4">
        {profile.company_logo_url ? (
          <img src={sizedImageUrl(profile.company_logo_url, 80)} alt="" width={80} height={80} className="h-20 w-20 rounded-lg border border-gray-200 object-cover" />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-lg bg-primary-50" aria-hidden="true">
            <Building2 className="h-10 w-10 text-primary-600" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold text-gray-900">{profile.business_name}</h1>
          {profile.verification_status === 'approved' && <StatusBadge kind="verification" status="approved" size="sm" className="mt-1" />}
          {(profile.city || profile.state) && (
            <p className="mt-2 flex items-center gap-1.5 text-base text-gray-700">
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {[profile.city, profile.state].filter(Boolean).join(', ')}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-3 text-base text-gray-700">
            <RatingStars rating={profile.average_rating || 0} readonly showNumber />
            {profile.total_hires ? <span>{t('publicProfile.hires', { count: profile.total_hires })}</span> : null}
          </div>
        </div>
      </div>
      {profile.description && (
        <div className="mt-4">
          <h2 className="text-lg font-semibold text-gray-900">{t('publicProfile.about')}</h2>
          <p className="mt-1 text-base text-gray-800">{profile.description}</p>
        </div>
      )}
      <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-gray-100 pt-4">
        {profile.industry && (
          <div><dt className="text-base text-gray-600">{t('publicProfile.industry')}</dt><dd className="text-base font-medium">{profile.industry}</dd></div>
        )}
        {profile.employee_count && (
          <div><dt className="text-base text-gray-600">{t('publicProfile.companySize')}</dt><dd className="text-base font-medium">{profile.employee_count}</dd></div>
        )}
      </dl>
      <div className="mt-3 border-t border-gray-100 pt-2">
        <ReportLink to={`/report/user/${employerId}`} label={t('publicProfile.reportEmployer')} />
      </div>
    </Card>
  );
};

export const PublicEmployerPage: React.FC = () => {
  const { employerId } = useParams<{ employerId: string }>();
  const { t, lang } = useI18n();
  const employer = usePublicEmployer(employerId);
  const jobs = employer.data?.activeJobs ?? [];

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={employer.data?.profile.business_name ?? ''} backTo="/worker/jobs" />
      <div className="max-w-3xl mx-auto px-4 py-5 space-y-5">
        {employer.isPending && <SkeletonList count={2} />}
        {employer.isError &&
          (getApiErrorCode(employer.error) === 'NOT_FOUND' ? (
            <EmptyState icon={SearchX} title={t('publicProfile.employerNotFound')} action={{ label: t('publicProfile.backToJobs'), to: '/worker/jobs' }} />
          ) : (
            <ErrorState error={employer.error} title={t('publicProfile.loadError')} onRetry={() => employer.refetch()} />
          ))}
        {employer.data && employerId && (
          <>
            <EmployerSummary profile={employer.data.profile} employerId={employerId} />
            <section aria-labelledby="open-jobs">
              <h2 id="open-jobs" className="mb-3 text-lg font-semibold text-gray-900">{t('publicProfile.openJobs', { count: jobs.length })}</h2>
              {jobs.length === 0 ? (
                <Card>
                  <EmptyState icon={Briefcase} title={t('publicProfile.noOpenJobs')} description={t('publicProfile.noOpenJobsHint')} action={{ label: t('publicProfile.backToJobs'), to: '/worker/jobs' }} />
                </Card>
              ) : (
                <ul className="space-y-3">
                  {jobs.map((job) => (
                    <li key={job.id}>
                      <Link to={`/worker/jobs/${job.id}`} className="block rounded-xl border border-gray-200 bg-white p-4 hover:border-primary-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
                        <span className="block text-lg font-semibold text-gray-900">{job.title}</span>
                        <span className="mt-1 block text-base font-medium text-green-800">{formatSalary(job.salary_min, job.salary_max, job.salary_type, lang)}</span>
                        {job.city && <span className="mt-1 block text-base text-gray-700">{job.city}</span>}
                        <span className="mt-2 inline-block text-base font-semibold text-primary-700">{t('publicProfile.viewJob')}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
};
