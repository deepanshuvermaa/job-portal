import React from 'react';
import { Link } from 'react-router-dom';
import { Building2, Eye, MapPin, Undo2 } from 'lucide-react';
import { Button, ButtonLink, Card, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatRelativeTime, formatSalary } from '../../../shared/lib/format';
import { ApplicationTimeline } from '../../applications/components/ApplicationTimeline';
import { HirePanel } from '../../applications/components/HirePanel';
import { WITHDRAWABLE, type WorkerApplication } from '../../applications/api';

/** Why the system closed the application, in the worker's words; an unknown reason reads as "no longer available". */
const CLOSED_MESSAGE: Partial<Record<NonNullable<WorkerApplication['closed_reason']>, string>> = {
  job_filled: 'myApplications.closedFilled',
  job_closed: 'myApplications.closedByEmployer',
  admin_removed: 'myApplications.closedByAdmin',
};

interface ApplicationCardProps {
  application: WorkerApplication;
  withdrawing: boolean;
  onWithdraw: () => void;
}

export const ApplicationCard: React.FC<ApplicationCardProps> = ({ application, withdrawing, onWithdraw }) => {
  const { t, lang } = useI18n();
  const job = application.jobs;
  const to = `/worker/jobs/${application.job_id}`;

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-900">
          <Link to={to} className="inline-flex min-h-11 items-center hover:underline">{job?.title || t('myApplications.job')}</Link>
        </h2>
        {application.closed_reason ? (
          <StatusBadge kind="job" status={application.closed_reason === 'job_filled' ? 'filled' : 'closed'} size="sm" />
        ) : (
          <StatusBadge kind="application" status={application.status} size="sm" />
        )}
      </div>
      {application.closed_reason && (
        <p className="mt-1 text-base text-gray-800">{t(CLOSED_MESSAGE[application.closed_reason] ?? 'myApplications.closedGone')}</p>
      )}
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-base text-gray-700">
        {job?.employer_name && (
          <li className="inline-flex items-center gap-1"><Building2 className="h-4 w-4" aria-hidden="true" />{job.employer_name}</li>
        )}
        {job?.city && (
          <li className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{job.city}</li>
        )}
      </ul>
      {job && (job.salary_min || job.salary_max) ? (
        <p className="mt-1 text-base font-medium text-green-800">{formatSalary(job.salary_min, job.salary_max, 'monthly', lang)}</p>
      ) : null}
      <p className="mt-1 text-base text-gray-600">{t('myApplications.appliedOn', { when: formatRelativeTime(application.created_at, lang) })}</p>
      {!application.closed_reason && (
        <div className="mt-4">
          <ApplicationTimeline application={application} />
        </div>
      )}
      <div className="mt-3">
        <HirePanel side="worker" application={application} counterpart={job?.employer_name || t('myApplications.employer')} jobTitle={job?.title} />
      </div>
      {application.employer_notes && (
        <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <p className="text-base font-medium text-gray-700">{t('myApplications.employerNote')}</p>
          <p className="text-base text-gray-900">{application.employer_notes}</p>
        </div>
      )}
      <div className="mt-3 flex flex-col gap-2 border-t border-gray-100 pt-3 sm:flex-row">
        <ButtonLink to={to} variant="outline" fullWidth icon={<Eye className="h-5 w-5" aria-hidden="true" />}>
          {t('myApplications.viewJob')}
        </ButtonLink>
        {WITHDRAWABLE.includes(application.status) && (
          <Button variant="ghost" fullWidth loading={withdrawing} onClick={onWithdraw} icon={<Undo2 className="h-5 w-5" aria-hidden="true" />}>
            {t('myApplications.withdraw')}
          </Button>
        )}
      </div>
    </Card>
  );
};
