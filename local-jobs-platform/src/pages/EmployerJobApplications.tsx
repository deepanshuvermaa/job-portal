import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AlertCircle, Users } from 'lucide-react';
import { EmptyState, ErrorState, LoadMore, PageHeader, SkeletonList, useConfirm } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { apiErrorMessage } from '../shared/lib/apiError';
import { useEmployerApplicants, useUpdateApplicationStatus, type ApplicationStatus } from '../features/applications/api';
import type { Applicant } from '../features/applications/components/ApplicantCard';
import { ApplicantRow, type EmployerApplicant } from '../features/applications/components/ApplicantRow';
import { ReviewPromptSheet } from '../features/applications/components/ReviewPromptSheet';
import { InterviewScheduler } from '../features/interviews/components/InterviewScheduler';
import { useUnlockedWorkerIds } from '../features/unlocks/api';
import { useCredits } from '../features/payments/api';
import { useBillingStatus } from '../features/payments/billingStatus';
import { useJob } from '../features/jobs/api';
import { JobTabs, type JobTab } from '../features/matching/components/JobTabs';
import { SuggestedWorkers } from '../features/matching/components/SuggestedWorkers';

const CreditsNotice: React.FC<{ credits: number | undefined }> = ({ credits }) => {
  const { t } = useI18n();
  if (credits === undefined) return null;
  if (credits > 0) {
    return <p className="rounded-lg border border-primary-200 bg-primary-50 p-3 text-base text-primary-800">{t('interviews.creditsLeft', { count: credits })}</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-base text-amber-900">
      <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span>{t('interviews.noCredits')}</span>
      <Link to="/employer/pricing" className="inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline">
        {t('interviews.buyCredits')}
      </Link>
      <ReviewPromptSheet />
    </div>
  );
};

export const EmployerJobApplications: React.FC = () => {
  const { jobId } = useParams();
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const applicants = useEmployerApplicants<EmployerApplicant>(jobId);
  const job = useJob(jobId);
  const { employerPays } = useBillingStatus();
  const credits = useCredits(employerPays);
  const updateStatus = useUpdateApplicationStatus();
  const [scheduling, setScheduling] = useState<Applicant | null>(null);
  const [tab, setTab] = useState<JobTab>('applicants');
  const creditsLeft = employerPays ? credits.data?.credits_remaining : undefined;

  const changeStatus = async (applicant: Applicant, status: ApplicationStatus) => {
    const name = applicant.worker_profiles?.full_name || t('applicants.candidate');
    const ok = await confirmAction(
      status === 'rejected'
        ? { title: t('applicants.confirmRejectTitle', { name }), message: t('applicants.confirmRejectBody'), confirmLabel: t('applicants.reject'), tone: 'danger' }
        : { title: t('applicants.confirmHireTitle', { name }), message: t('applicants.confirmHireBody', { name }), confirmLabel: t('applicants.markHired') }
    );
    if (!ok) return;
    updateStatus.mutate(
      { applicationId: applicant.id, status },
      { onSuccess: () => toast.success(t('applicants.updated')), onError: (error) => toast.error(apiErrorMessage(error, t)) }
    );
  };

  const list = applicants.data?.items ?? [];
  const jobTitle = (job.data?.title as string | undefined) ?? '';
  // One credit covers a worker: once unlocked, booking an interview is free (CONTRACTS A20).
  const unlockedIds = useUnlockedWorkerIds();

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('applicants.title')} subtitle={(job.data?.title as string | undefined) ?? t('applicants.subtitle')} backTo="/employer/jobs" />
      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        <CreditsNotice credits={creditsLeft} />
        <JobTabs tab={tab} onChange={setTab} showSuggested={job.data?.status === 'open'} />
        {tab === 'suggested' && jobId && <SuggestedWorkers jobId={jobId} />}
        {tab === 'applicants' && applicants.isPending && <SkeletonList count={3} />}
        {tab === 'applicants' && applicants.isError && !applicants.data && <ErrorState error={applicants.error} title={t('applicants.loadError')} onRetry={() => applicants.refetch()} />}
        {tab === 'applicants' && applicants.isSuccess && list.length === 0 && (
          <EmptyState icon={Users} title={t('applicants.empty')} description={t('applicants.emptyHint')} action={{ label: t('applicants.emptyAction'), to: '/employer/jobs' }} />
        )}
        {tab === 'applicants' &&
          list.map((applicant) => (
            <ApplicantRow
              key={applicant.id}
              applicant={applicant}
              jobTitle={jobTitle}
              busy={updateStatus.isPending && updateStatus.variables?.applicationId === applicant.id}
              onSchedule={() => setScheduling(applicant)}
              onHire={() => changeStatus(applicant, 'hired')}
              onReject={() => changeStatus(applicant, 'rejected')}
            />
          ))}
        {tab === 'applicants' && <LoadMore query={applicants} />}
      </div>
      <InterviewScheduler
        open={scheduling !== null}
        applicationId={scheduling?.id ?? ''}
        workerName={scheduling?.worker_profiles?.full_name || t('applicants.candidate')}
        jobTitle={(job.data?.title as string | undefined) ?? ''}
        prepaid={Boolean(scheduling?.worker_id && unlockedIds.data?.has(scheduling.worker_id))}
        onClose={() => setScheduling(null)}
      />
      <ReviewPromptSheet />
    </div>
  );
};
