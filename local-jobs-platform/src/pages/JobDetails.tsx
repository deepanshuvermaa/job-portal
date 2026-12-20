import React, { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Briefcase, Building2, IndianRupee, MapPin, SearchX, Star } from 'lucide-react';
import { ButtonLink, Card, EmptyState, ErrorState, PageHeader, SkeletonList, StatusBadge } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { formatSalary } from '../shared/lib/format';
import { getApiErrorCode } from '../shared/lib/apiError';
import { updateSEO, SEO_PRESETS, generateJobPostingSchema } from '../utils/seo';
import { WORK_TYPES } from '../utils/constants';
import type { Language } from '../types';
import { useJob, type Job } from '../features/jobs/api';
import { EmployerInfo, JobHighlights, JobPerks, JobRequirements } from '../features/jobs/components/JobSections';
import { optionLabel } from '../features/jobs/optionLabel';
import { ApplyCard, SafetyNotice } from '../features/jobs/components/ApplyCard';
import { InvitedBanner } from '../features/matching/components/InvitedBanner';

function useJobPostingSchema(job: Job | undefined, language: Language) {
  useEffect(() => {
    if (!job) return;
    updateSEO(SEO_PRESETS.jobPosting(job.title, job.city || 'India', language));
    const schema = generateJobPostingSchema({
      title: job.title,
      description: job.description ?? '',
      company: (job.employer || job.employer_profiles)?.business_name || 'Employer',
      location: { city: job.city || 'India', area: job.location || '' },
      salary: { min: job.salary_min || 0, max: job.salary_max || 0, type: job.salary_type || 'monthly' },
      datePosted: job.created_at || new Date().toISOString(),
      employmentType: job.employment_type || 'full-time',
    });
    document.getElementById('job-schema')?.remove();
    const script = document.createElement('script');
    script.id = 'job-schema';
    script.type = 'application/ld+json';
    script.text = JSON.stringify(schema);
    document.head.appendChild(script);
    return () => document.getElementById('job-schema')?.remove();
  }, [job, language]);
}

const JobHeader: React.FC<{ job: Job }> = ({ job }) => {
  const { t, lang } = useI18n();
  const employer = job.employer || job.employer_profiles;
  const workType = optionLabel(WORK_TYPES, job.employment_type, lang);
  return (
    <div className="space-y-2">
      <h2 className="text-2xl font-semibold text-gray-900 leading-tight">{job.title}</h2>
      {employer?.business_name && (
        <p className="flex items-center gap-1.5 text-lg font-medium text-gray-800">
          <Building2 className="h-5 w-5 text-gray-500" aria-hidden="true" />
          {employer.business_name}
        </p>
      )}
      <p className="flex items-center gap-1.5 text-lg font-semibold text-green-800">
        <IndianRupee className="h-5 w-5" aria-hidden="true" />
        {formatSalary(job.salary_min, job.salary_max, job.salary_type, lang)}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-base text-gray-700">
        {job.city && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{job.city}</span>}
        {workType && <span className="inline-flex items-center gap-1"><Briefcase className="h-4 w-4" aria-hidden="true" />{workType}</span>}
      </div>
      {job.is_featured && (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-base font-semibold text-amber-900">
          <Star className="h-4 w-4" aria-hidden="true" /> {t('jobDetails.featured')}
        </span>
      )}
    </div>
  );
};

/** A job that closed or filled stays readable for a worker who saved it or applied, but takes no new applications. */
const ClosedBanner: React.FC<{ status: string }> = ({ status }) => {
  const { t } = useI18n();
  return (
    <Card className="border-gray-300 bg-gray-100">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge kind="job" status={status} />
        <p className="text-lg font-semibold text-gray-900">{t(status === 'filled' ? 'jobDetails.closedFilled' : 'jobDetails.closedOther')}</p>
      </div>
      <p className="mt-1 text-base text-gray-800">{t('jobDetails.closedHint')}</p>
      <ButtonLink to="/worker/jobs" variant="outline" fullWidth className="mt-3">
        {t('jobDetails.findOther')}
      </ButtonLink>
    </Card>
  );
};

const Shell: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="min-h-screen bg-gray-50 pb-nav">
    <PageHeader title={title} backTo="/worker/jobs" />
    <div className="max-w-3xl mx-auto px-4 py-5 space-y-4">{children}</div>
  </div>
);

export const JobDetails: React.FC = () => {
  const { jobId } = useParams();
  const { t, lang } = useI18n();
  const job = useJob(jobId);
  useJobPostingSchema(job.data, lang);

  if (job.isPending) {
    return (
      <Shell title={t('ui.loading')}>
        <SkeletonList count={3} />
      </Shell>
    );
  }
  if (job.isError) {
    return (
      <Shell title={t('jobDetails.pageTitle')}>
        {getApiErrorCode(job.error) === 'NOT_FOUND' ? (
          <EmptyState icon={SearchX} title={t('jobDetails.notFound')} action={{ label: t('jobDetails.notFoundAction'), to: '/worker/jobs' }} />
        ) : (
          <ErrorState error={job.error} title={t('jobDetails.loadError')} onRetry={() => job.refetch()} />
        )}
      </Shell>
    );
  }

  const data = job.data;
  const employer = data.employer || data.employer_profiles;
  return (
    <Shell title={t('jobDetails.pageTitle')}>
      {data.status && data.status !== 'open' && <ClosedBanner status={data.status} />}
      {data.invited_at && (!data.status || data.status === 'open') && <InvitedBanner jobId={data.id} employerName={employer?.business_name} />}
      <JobHeader job={data} />
      <SafetyNotice jobId={data.id} />
      <JobHighlights job={data} />
      {data.description && (
        <Card>
          <h2 className="text-lg font-semibold text-gray-900">{t('jobDetails.description')}</h2>
          <p className="mt-2 whitespace-pre-line text-base leading-relaxed text-gray-800">{data.description}</p>
        </Card>
      )}
      <JobRequirements job={data} />
      <JobPerks job={data} />
      {employer && <EmployerInfo job={data} employer={employer} />}
      {(!data.status || data.status === 'open') && <ApplyCard jobId={data.id} />}
    </Shell>
  );
};
