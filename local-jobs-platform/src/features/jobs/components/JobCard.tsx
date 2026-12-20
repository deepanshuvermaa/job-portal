import React from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Building2, Clock, Home, MapPin } from 'lucide-react';
import { Card, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDistance, formatRelativeTime, formatSalary } from '../../../shared/lib/format';
import { WORK_TYPES } from '../../../utils/constants';
import { optionLabel } from '../optionLabel';
import type { Job } from '../api';

interface JobCardProps {
  job: Job;
  to: string;
  /** Status or match badges shown next to the title. */
  badges?: React.ReactNode;
  /** One primary and at most one secondary action. */
  actions?: React.ReactNode;
  /** Extra line under the details, e.g. when it was saved. */
  meta?: React.ReactNode;
}

/** The one job card: title, verified employer, pay with period, place, type and age (UX_PRINCIPLES rule 5). */
export const JobCard: React.FC<JobCardProps> = ({ job, to, badges, actions, meta }) => {
  const { t, lang } = useI18n();
  const employer = job.employer || job.employer_profiles;
  const verified = Boolean(employer?.is_verified || employer?.verification_status === 'approved');
  const workType = optionLabel(WORK_TYPES, job.employment_type, lang);

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-900">
          <Link to={to} className="inline-flex min-h-11 items-center hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 rounded">
            {job.title}
          </Link>
        </h2>
        {badges && <div className="flex shrink-0 flex-wrap justify-end gap-1.5">{badges}</div>}
      </div>
      {employer?.business_name && (
        <p className="mt-1 flex flex-wrap items-center gap-2 text-base text-gray-800">
          <Building2 className="h-4 w-4 text-gray-500" aria-hidden="true" />
          {employer.business_name}
          {verified && <StatusBadge kind="verification" status="approved" size="sm" />}
        </p>
      )}
      <p className="mt-2 text-base font-semibold text-green-800">{formatSalary(job.salary_min, job.salary_max, job.salary_type, lang)}</p>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-base text-gray-700">
        {job.city && (
          <li className="inline-flex items-center gap-1">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            {job.city}
            {typeof job.distance_km === 'number' && <span className="font-semibold text-gray-900">· {formatDistance(job.distance_km, lang)}</span>}
          </li>
        )}
        {workType && (
          <li className="inline-flex items-center gap-1"><Briefcase className="h-4 w-4" aria-hidden="true" />{workType}</li>
        )}
        {job.is_remote && (
          <li className="inline-flex items-center gap-1"><Home className="h-4 w-4" aria-hidden="true" />{t('jobCard.remote')}</li>
        )}
        {job.created_at && (
          <li className="inline-flex items-center gap-1 text-gray-600">
            <Clock className="h-4 w-4" aria-hidden="true" />
            {t('jobCard.postedAgo', { when: formatRelativeTime(job.created_at, lang) })}
          </li>
        )}
      </ul>
      {meta && <div className="mt-2 text-base text-gray-700">{meta}</div>}
      {actions && <div className="mt-3 flex flex-col gap-2 border-t border-gray-100 pt-3 sm:flex-row">{actions}</div>}
    </Card>
  );
};
