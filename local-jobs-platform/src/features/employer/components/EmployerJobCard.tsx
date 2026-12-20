import React from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, CalendarPlus, Lock, MapPin, Pencil, RotateCcw, Users } from 'lucide-react';
import { Button, Card, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatRelativeTime, formatSalary } from '../../../shared/lib/format';
import type { Job } from '../../jobs/api';
import type { JobStatusAction } from '../api';
import { JobRejectionNote } from '../../admin/components/JobRejectionNote';

const LINK_CLASS = 'inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-primary-700';

export const EmployerJobCard: React.FC<{
  job: Job;
  busy: boolean;
  onAction: (action: JobStatusAction) => void;
}> = ({ job, busy, onAction }) => {
  const { t, lang } = useI18n();
  const held = job.status === 'draft' && Boolean(job.moderation_reasons?.length);
  const beingChecked = job.status === 'open' && Boolean(job.moderation_reasons?.includes('risky_phrase'));
  const editable = job.status === 'open' || job.status === 'draft';
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-gray-900">{job.title}</h2>
          <p className="mt-1 text-base font-medium text-green-800">{formatSalary(job.salary_min, job.salary_max, job.salary_type, lang)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-base text-gray-700">
            {job.city && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-4 w-4" aria-hidden="true" />
                {job.city}
              </span>
            )}
            {job.created_at && <span>{t('employerJobs.postedOn', { when: formatRelativeTime(job.created_at, lang) })}</span>}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <StatusBadge kind="job" status={job.status === 'cancelled' && job.rejection_reason ? 'rejected' : job.status} size="sm" />
          {beingChecked && <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-base font-medium text-amber-900">{t('employerJobs.beingChecked')}</span>}
          {held && <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-base font-medium text-amber-900">{t('employerJobs.underReview')}</span>}
        </div>
      </div>
      {job.status === 'draft' && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-base text-amber-900">
          {job.moderation_reasons?.includes('risky_phrase') ? t('employerJobs.heldHint') : t('employerJobs.draftHint')}
        </p>
      )}
      <JobRejectionNote job={job} />
      <div className="mt-3 flex flex-wrap items-center gap-x-4 border-t border-gray-100 pt-2">
        <Link to={`/employer/jobs/${job.id}/applications`} className={LINK_CLASS}>
          <Users className="h-5 w-5" aria-hidden="true" />
          {t('employerJobs.viewApplicants')}
        </Link>
        <Link to={`/employer/jobs/${job.id}/analytics`} className={LINK_CLASS}>
          <BarChart3 className="h-5 w-5" aria-hidden="true" />
          {t('employerJobs.analytics')}
        </Link>
        {editable && (
          <Link to={`/employer/jobs/${job.id}/edit`} className={LINK_CLASS}>
            <Pencil className="h-5 w-5" aria-hidden="true" />
            {t('employerJobs.edit')}
          </Link>
        )}
      </div>
      {job.status === 'open' && (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => onAction('extend')} icon={<CalendarPlus className="h-4 w-4" aria-hidden="true" />}>
            {t('employerJobs.extend')}
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onAction('close')} icon={<Lock className="h-4 w-4" aria-hidden="true" />}>
            {t('employerJobs.close')}
          </Button>
        </div>
      )}
      {job.status === 'closed' && (
        <div className="mt-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => onAction('reopen')} icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}>
            {t('employerJobs.reopen')}
          </Button>
        </div>
      )}
    </Card>
  );
};
