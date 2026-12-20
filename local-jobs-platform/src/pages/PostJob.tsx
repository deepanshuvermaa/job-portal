import React from 'react';
import { useParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { ErrorState, PageHeader, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { useEmployerJob } from '../features/jobs/api';
import { PostJobEditor } from '../features/employer/components/PostJobEditor';

const EDITABLE_STATUSES = ['draft', 'open'];

/** The server's answer for a job that is gone or not this employer's: nothing to edit, so no retry button. */
const notYours = (error: unknown) => isAxiosError(error) && (error.response?.status === 404 || error.response?.status === 403);

/** A new job at /employer/post-job; an existing one, prefilled, at /employer/jobs/:jobId/edit. */
export const PostJob: React.FC = () => {
  const { t } = useI18n();
  const { jobId } = useParams<{ jobId: string }>();
  // The one job, fetched directly (CONTRACTS A38): never a walk through the paged list.
  const found = useEmployerJob(jobId);
  const job = found.data;
  const missing = Boolean(jobId) && ((found.isError && notYours(found.error)) || (found.isSuccess && !EDITABLE_STATUSES.includes(job?.status ?? '')));

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader
        title={jobId ? t('postJob.editTitle') : t('postJob.title')}
        subtitle={jobId ? t('postJob.editSubtitle') : t('postJob.subtitle')}
        backTo="/employer/jobs"
      />
      <div className="mx-auto max-w-3xl px-4 py-4">
        {jobId && found.isPending && <SkeletonList count={3} />}
        {jobId && found.isError && !missing && <ErrorState error={found.error} title={t('employerJobs.loadError')} onRetry={() => found.refetch()} />}
        {missing && <ErrorState message={t('postJob.notEditable')} title={t('postJob.notEditableTitle')} />}
        {!jobId && <PostJobEditor />}
        {job && !missing && <PostJobEditor key={job.id} job={job} />}
      </div>
    </div>
  );
};
