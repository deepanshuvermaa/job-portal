import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Briefcase, Calendar, CheckCircle, MapPin, XCircle } from 'lucide-react';
import { Button, Card, EmptyState, ErrorState, Input, Select, SkeletonList, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate, formatSalary } from '../../../shared/lib/format';
import { optionLabel } from '../../jobs/optionLabel';
import { WORK_TYPES } from '../../../utils/constants';
import { useAdminJobs, useCan, type AdminJob } from '../api';
import { useAdminActions } from '../useAdminActions';
import { HoldReasons } from './HoldReasons';
import { RejectReasonModal } from './RejectReasonModal';

const STATUSES = ['draft', 'open', 'closed', 'filled', 'cancelled'] as const;

const JobRow: React.FC<{ job: AdminJob; busy: boolean; canDecide: boolean; onApprove: () => void; onReject: () => void }> = ({ job, busy, canDecide, onApprove, onReject }) => {
  const { t, lang } = useI18n();
  const waiting = job.status === 'draft';
  const live = job.status === 'open';
  const rejectedWhy = job.status === 'cancelled' && job.rejection_reason ? [t(`rejectionReasons.${job.rejection_reason}`), job.rejection_note].filter(Boolean).join('. ') : null;
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <h3 className="flex-1 break-words text-lg font-semibold text-gray-900"><Link to={`/admin/jobs/${job.id}`} className="inline-flex min-h-[44px] items-center text-primary-800 underline">{job.title}</Link></h3>
        <StatusBadge kind="job" status={job.status} size="sm" />
      </div>
      {(waiting || live) && <HoldReasons reasons={job.moderation_reasons} phrases={job.moderation_phrases} />}
      {rejectedWhy && <p className="mt-1 text-base font-medium text-red-800">{t('adminJobs.rejectedWhy', { reason: rejectedWhy })}</p>}
      {job.description && <p className="mt-1 line-clamp-2 break-words text-base text-gray-700">{job.description}</p>}
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-base text-gray-600">
        {job.city && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{job.city}</span>}
        {job.employment_type && <span className="inline-flex items-center gap-1"><Briefcase className="h-4 w-4" aria-hidden="true" />{optionLabel(WORK_TYPES, job.employment_type, lang)}</span>}
        <span>{formatSalary(job.salary_min, job.salary_max, job.salary_type, lang)}</span>
        <span className="inline-flex items-center gap-1"><Calendar className="h-4 w-4" aria-hidden="true" />{t('adminJobs.posted', { date: formatDate(job.created_at, lang) })}</span>
      </p>
      {job.employer?.business_name && (
        <p className="mt-1 text-base text-gray-700">
          {t('adminJobs.postedBy', { name: job.employer.business_name })}
          {job.employer.city && ` · ${job.employer.city}`}
        </p>
      )}
      {canDecide && (waiting || live) && (
        <div className="mt-3 flex gap-2 border-t border-gray-100 pt-3">
          {waiting && (
            <Button size="sm" loading={busy} onClick={onApprove} icon={<CheckCircle className="h-4 w-4" aria-hidden="true" />}>
              {t('adminJobs.approve')}
            </Button>
          )}
          <Button variant="outline" size="sm" disabled={busy} onClick={onReject} icon={<XCircle className="h-4 w-4" aria-hidden="true" />}>
            {t(live ? 'adminJobs.takeDown' : 'adminJobs.reject')}
          </Button>
        </div>
      )}
    </Card>
  );
};

/** All jobs with server-side city and status filters; rejected jobs are stored as 'cancelled' (A12). */
export const AdminJobsList: React.FC = () => {
  const { t } = useI18n();
  const actions = useAdminActions();
  const canDecide = useCan('jobs.moderate');
  const [params] = useSearchParams();
  const [cityDraft, setCityDraft] = useState('');
  const [filters, setFilters] = useState<{ city?: string; status?: string }>({});
  const [rejecting, setRejecting] = useState<string | null>(null);
  const jobId = params.get('job') ?? undefined;
  const jobs = useAdminJobs({ ...filters, id: jobId });
  const items = jobs.data?.pages.flat() ?? [];

  return (
    <div className="space-y-4">
      {jobId && (
        <p className="text-base text-gray-700">
          {t('adminJobs.oneJob')} <Link to="/admin/jobs" className="inline-flex min-h-[44px] items-center font-medium text-primary-700 underline">{t('adminJobs.showAll')}</Link>
        </p>
      )}
      <Card>
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            setFilters((f) => ({ ...f, city: cityDraft.trim() || undefined }));
          }}
        >
          <Input label={t('adminJobs.cityFilter')} placeholder={t('adminJobs.cityPlaceholder')} value={cityDraft} onChange={(e) => setCityDraft(e.target.value)} />
          <Select
            label={t('adminJobs.statusFilter')}
            value={filters.status ?? ''}
            onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value || undefined }))}
            options={[
              { value: '', label: t('adminJobs.allStatuses') },
              ...STATUSES.map((s) => ({ value: s, label: s === 'cancelled' ? t('adminJobs.rejectedOrCancelled') : t(`status.job.${s}`) })),
            ]}
          />
          <Button type="submit" className="shrink-0">{t('adminJobs.applyFilter')}</Button>
        </form>
      </Card>
      {jobs.isPending && <SkeletonList count={3} />}
      {jobs.isError && <ErrorState error={jobs.error} title={t('adminJobs.loadError')} onRetry={() => jobs.refetch()} />}
      {jobs.isSuccess && items.length === 0 && (
        <EmptyState icon={Briefcase} title={t('adminJobs.empty')} description={t('adminJobs.emptyHint')} />
      )}
      {items.map((job) => (
        <JobRow key={job.id} job={job} busy={actions.busyId === job.id} canDecide={canDecide} onApprove={() => actions.approveJob(job.id)} onReject={() => setRejecting(job.id)} />
      ))}
      {jobs.hasNextPage && (
        <div className="text-center">
          <Button variant="outline" loading={jobs.isFetchingNextPage} onClick={() => jobs.fetchNextPage()}>
            {t('adminJobs.loadMore')}
          </Button>
        </div>
      )}
      {rejecting && (
        <RejectReasonModal
          target="live_job"
          count={1}
          busy={actions.busyId === rejecting}
          onClose={() => setRejecting(null)}
          onConfirm={({ code, note }) =>
            actions.rejectJob(rejecting, { code: code ?? 'policy_violation', note }, () => setRejecting(null))
          }
        />
      )}
    </div>
  );
};
