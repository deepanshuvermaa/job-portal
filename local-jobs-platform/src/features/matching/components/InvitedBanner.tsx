import React from 'react';
import toast from 'react-hot-toast';
import { MailCheck, Send } from 'lucide-react';
import { Button, Card } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useApplyToJob, useJobAppliedState } from '../../jobs/api';

/** On a job that invited this worker: who asked, and Apply one tap away. Gone once they have applied. */
export const InvitedBanner: React.FC<{ jobId: string; employerName?: string }> = ({ jobId, employerName }) => {
  const { t } = useI18n();
  const apply = useApplyToJob(jobId);
  const appliedState = useJobAppliedState(jobId);
  if (apply.isSuccess || appliedState.data?.applied) return null;

  const send = () =>
    apply.mutate(
      { cover_letter: null, expected_salary: null },
      { onSuccess: () => toast.success(t('jobDetails.appliedToast')), onError: (error) => toast.error(apiErrorMessage(error, t)) }
    );

  return (
    <Card className="border-primary-200 bg-primary-50">
      <p className="flex items-center gap-2 text-lg font-semibold text-primary-900">
        <MailCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
        {employerName ? t('matching.invitedBy', { employer: employerName }) : t('matching.invitedByEmployer')}
      </p>
      <p className="mt-1 text-base text-primary-900">{t('matching.invitedHint')}</p>
      <Button size="lg" fullWidth className="mt-3" loading={apply.isPending} icon={<Send className="h-5 w-5" aria-hidden="true" />} onClick={send}>
        {t('matching.applyNow')}
      </Button>
    </Card>
  );
};
