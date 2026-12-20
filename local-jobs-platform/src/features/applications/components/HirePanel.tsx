import React from 'react';
import toast from 'react-hot-toast';
import { BadgeCheck, Hourglass } from 'lucide-react';
import { Button } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useConfirmHire, type HireState } from '../api';

interface HirePanelProps {
  side: 'employer' | 'worker';
  application: HireState & { id: string };
  /** The other party's name (the candidate for an employer, the business for a worker). */
  counterpart: string;
  jobTitle?: string;
}

/**
 * Where the two-sided hire stands, and the one step this side can take once the other side has said yes.
 */
export const HirePanel: React.FC<HirePanelProps> = ({ side, application, counterpart, jobTitle = '' }) => {
  const { t } = useI18n();
  const confirm = useConfirmHire();
  const mine = side === 'employer' ? application.hire_confirmed_by_employer_at : application.hire_confirmed_by_worker_at;
  const theirs = side === 'employer' ? application.hire_confirmed_by_worker_at : application.hire_confirmed_by_employer_at;

  if (application.status === 'hired') {
    return <p className="flex items-center gap-2 rounded-lg bg-green-50 p-3 text-base font-semibold text-green-900"><BadgeCheck className="h-5 w-5" aria-hidden="true" />{t(`hire.${side}Hired`, { name: counterpart, job: jobTitle })}</p>;
  }
  if (application.status !== 'shortlisted' && application.status !== 'pending') return null;
  if (mine) {
    return <p className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-base text-amber-900"><Hourglass className="h-5 w-5 shrink-0" aria-hidden="true" />{t(`hire.${side}Waiting`, { name: counterpart })}</p>;
  }
  // Nothing to answer until the other side has said yes; the employer starts it from the applicant card.
  if (!theirs) return null;

  // A worker may have applied to several of this employer's jobs, so the offer names the job (QW-07).
  const askKey = side === 'worker' && jobTitle ? 'hire.workerAskJob' : `hire.${side}Ask`;
  const submit = () =>
    confirm.mutate(application.id, {
      onSuccess: ({ outcome }) => toast.success(t(outcome === 'hired' ? 'hire.doneHired' : 'hire.doneWaiting', { name: counterpart })),
      onError: (error) => toast.error(apiErrorMessage(error, t)),
    });

  return (
    <div className="rounded-lg border border-primary-200 bg-primary-50 p-3">
      <p className="text-base font-semibold text-primary-900">{t(askKey, { name: counterpart, job: jobTitle })}</p>
      <p className="mt-1 text-base text-primary-900">{t(`hire.${side}AskBody`)}</p>
      <Button className="mt-3" size="xl" fullWidth loading={confirm.isPending} onClick={submit}>
        {t(`hire.${side}Confirm`)}
      </Button>
    </div>
  );
};
