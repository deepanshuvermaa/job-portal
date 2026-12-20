import React from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Check, MapPin, UserPlus } from 'lucide-react';
import { Button, ButtonLink, Card, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage, getApiErrorCode } from '../../../shared/lib/apiError';
import { useInviteWorker, type SuggestedWorker } from '../api';
import { MatchReasonsLine } from './MatchReasonsLine';
import { MatchTierBadge } from './MatchTierBadge';

const SKILLS_SHOWN = 4;

/** Words the failures an employer can fix or wait out; anything else uses the shared message. */
function inviteError(error: unknown, t: (key: string) => string): string {
  const code = getApiErrorCode(error);
  if (code === 'RATE_LIMITED') return t('matching.inviteLimit');
  if (code === 'ALREADY_APPLIED') return t('matching.workerApplied');
  if (code === 'JOB_NOT_OPEN') return t('matching.jobNotOpen');
  return apiErrorMessage(error, t);
}

/** One suggested worker: why they fit, and Invite to apply as the one primary action. No phone number here. */
export const SuggestedWorkerCard: React.FC<{ jobId: string; worker: SuggestedWorker }> = ({ jobId, worker }) => {
  const { t } = useI18n();
  const invite = useInviteWorker(jobId);
  const invited = worker.invited_at !== null;
  const skills = (worker.skills ?? []).slice(0, SKILLS_SHOWN).join(', ');

  const send = () =>
    invite.mutate(worker.user_id, {
      onSuccess: () => toast.success(t('matching.inviteSent')),
      onError: (error) => toast.error(inviteError(error, t)),
    });

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-semibold text-gray-900">
          <Link to={`/employer/workers/${worker.user_id}`} className="inline-flex min-h-11 items-center rounded hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
            {worker.full_name}
          </Link>
        </h3>
        <MatchTierBadge tier={worker.tier} />
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-gray-800">
        {worker.city && (
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            {worker.city}
          </span>
        )}
        {worker.experience_years !== null && <span>{t('matching.years', { count: worker.experience_years })}</span>}
        {worker.verification_status === 'approved' && <StatusBadge kind="verification" status="approved" size="sm" />}
      </p>
      {skills && <p className="mt-1 text-base text-gray-700">{t('matching.skillsLine', { skills })}</p>}
      <div className="mt-2">
        <MatchReasonsLine reasons={worker.reasons} />
      </div>
      <div className="mt-3 flex flex-col gap-2 border-t border-gray-100 pt-3 sm:flex-row">
        {invited ? (
          <Button fullWidth variant="outline" disabled icon={<Check className="h-5 w-5" aria-hidden="true" />}>
            {t('matching.invited')}
          </Button>
        ) : (
          <Button fullWidth loading={invite.isPending} icon={<UserPlus className="h-5 w-5" aria-hidden="true" />} onClick={send}>
            {t('matching.invite')}
          </Button>
        )}
        <ButtonLink to={`/employer/workers/${worker.user_id}`} variant="outline" fullWidth>
          {t('matching.seeProfile')}
        </ButtonLink>
      </div>
    </Card>
  );
};
