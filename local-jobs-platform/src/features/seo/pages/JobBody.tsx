import React from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Building2, Clock, MapPin, Send } from 'lucide-react';
import { ButtonLink, Card, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatRelativeTime, formatSalary } from '../../../shared/lib/format';
import { useAuthStore } from '../../../store/authStore';
import { WORK_TYPES } from '../../../utils/constants';
import { EmployerInfo, JobHighlights, JobPerks, JobRequirements } from '../../jobs/components/JobSections';
import { SafetyNotice } from '../../jobs/components/ApplyCard';
import { optionLabel } from '../../jobs/optionLabel';
import type { Job } from '../../jobs/api';
import type { SeoPage } from '../api';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { LinkClusters } from '../components/LinkClusters';
import { ReadAloud } from '../components/ReadAloud';
import { WhatsAppShare } from '../components/WhatsAppShare';
import { applyPath } from '../applyPath';
import { jobPath } from '../paths';

/** "Gomti Nagar, Lucknow": the locality and the city, without repeating the city. */
const placeOf = (job: Job) => [...new Set([job.location, job.city].filter((part): part is string => Boolean(part?.trim())))].join(', ');

const SimilarJobs: React.FC<{ jobs: Job[] }> = ({ jobs }) => {
  const { t, lang } = useI18n();
  if (jobs.length === 0) return null;
  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-900">{t('seoPages.similarJobs')}</h2>
      <ul className="mt-2 divide-y divide-gray-100">
        {jobs.map((job) => (
          <li key={job.id} className="py-3">
            <Link to={jobPath(job, lang)} className="font-semibold text-gray-900 underline-offset-4 hover:text-primary-700 hover:underline">
              {job.title}
            </Link>
            {job.employer?.business_name && <p className="text-base text-gray-700">{job.employer.business_name}</p>}
            <p className="text-base font-semibold text-green-800">{formatSalary(job.salary_min, job.salary_max, job.salary_type, lang)}</p>
            {job.city && <p className="text-base text-gray-600">{job.city}</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
};

/** A closed, expired or unknown job: say so plainly and offer the similar open jobs. */
const ClosedJob: React.FC<{ page: SeoPage }> = ({ page }) => {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <Breadcrumbs links={page.breadcrumbs} />
      <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-6 text-center sm:p-10">
        <h1 className="text-2xl font-semibold text-gray-900">{t('seoPages.jobClosedTitle')}</h1>
        <p className="mx-auto mt-2 max-w-lg text-base text-gray-700">{t('seoPages.jobClosedText')}</p>
        <ButtonLink to="/jobs" size="lg" className="mt-6">
          {t('seoPages.seeAllJobs')}
        </ButtonLink>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <SimilarJobs jobs={page.similar ?? []} />
      </div>
      <div className="mt-10">
        <LinkClusters clusters={page.clusters} />
      </div>
    </div>
  );
};

/**
 * One job, readable without signing in: title, employer and pay first, Apply, "send to a friend" on WhatsApp and
 * read-aloud, then the highlights, description, requirements, employer and safety note; similar jobs beside it.
 */
export const JobBody: React.FC<{ page: SeoPage }> = ({ page }) => {
  const { t, lang } = useI18n();
  const role = useAuthStore((s) => (s.isAuthenticated ? s.user?.role : undefined));
  const job = page.job;
  if (page.status === 404 || !job) return <ClosedJob page={page} />;

  const employer = job.employer;
  const pay = formatSalary(job.salary_min, job.salary_max, job.salary_type, lang);
  const place = placeOf(job);
  const workType = optionLabel(WORK_TYPES, job.employment_type, lang);
  const apply = applyPath(role, job.id);
  const share = t('seoPages.shareText', { title: job.title, pay, place, url: page.canonical });
  const spoken = [job.title, employer?.business_name, pay, place, workType, job.description].filter(Boolean).join('. ');

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
      <Breadcrumbs links={page.breadcrumbs} />
      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-4">
          <Card>
            <h1 className="break-words text-2xl font-semibold text-gray-900 sm:text-3xl">{job.title}</h1>
            {employer?.business_name && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-base text-gray-800">
                <Building2 className="h-5 w-5 text-gray-500" aria-hidden="true" />
                {employer.business_name}
                {employer.is_verified && <StatusBadge kind="verification" status="approved" size="sm" />}
              </p>
            )}
            <p className="mt-3 text-xl font-semibold text-green-800 sm:text-2xl">{pay}</p>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-base text-gray-700">
              {place && (
                <li className="inline-flex items-center gap-1.5">
                  <MapPin className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {place}
                </li>
              )}
              {workType && (
                <li className="inline-flex items-center gap-1.5">
                  <Briefcase className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {workType}
                </li>
              )}
              {job.created_at && (
                <li className="inline-flex items-center gap-1.5 text-gray-600">
                  <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {t('jobCard.postedAgo', { when: formatRelativeTime(job.created_at, lang) })}
                </li>
              )}
            </ul>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {apply && (
                <ButtonLink to={apply} size="lg" icon={<Send className="h-5 w-5" aria-hidden="true" />}>
                  {t('seoPages.apply')}
                </ButtonLink>
              )}
              <WhatsAppShare text={share} />
              <ReadAloud text={spoken} lang={lang} />
            </div>
            {apply && !role && <p className="mt-2 text-base text-gray-600">{t('seoPages.applyHint')}</p>}
            {role === 'employer' && <p className="mt-3 text-base text-gray-700">{t('seoPages.employersCannotApply')}</p>}
          </Card>
          <JobHighlights job={job} />
          {job.description && (
            <Card>
              <h2 className="text-lg font-semibold text-gray-900">{t('seoPages.description')}</h2>
              <p className="mt-2 whitespace-pre-line break-words text-base leading-relaxed text-gray-800">{job.description}</p>
            </Card>
          )}
          <JobRequirements job={job} />
          <JobPerks job={job} />
          {employer && <EmployerInfo job={job} employer={employer} />}
          <SafetyNotice jobId={job.id} />
        </div>
        <aside className="space-y-4">
          <SimilarJobs jobs={page.similar ?? []} />
        </aside>
      </div>
      <div className="mt-10">
        <LinkClusters clusters={page.clusters} />
      </div>
      {apply && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-200 bg-white/95 p-3 backdrop-blur lg:hidden">
          <ButtonLink to={apply} size="lg" fullWidth icon={<Send className="h-5 w-5" aria-hidden="true" />}>
            {t('seoPages.apply')}
          </ButtonLink>
        </div>
      )}
    </div>
  );
};
