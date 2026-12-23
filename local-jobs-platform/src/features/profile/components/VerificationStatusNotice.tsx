import React from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Pencil, Send, XCircle } from 'lucide-react';
import { Button, Card } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useResubmitVerification, type ProfileKind } from '../api';
import { rejectionCopy } from '../rejection';

export interface VerificationFields {
  verification_status?: string;
  rejection_code?: string | null;
  rejection_reason?: string | null;
}

const EDIT_PATH: Record<ProfileKind, string> = { worker: '/worker/profile/edit', employer: '/employer/profile/edit' };

/**
 * Tells a rejected worker or employer why, in their own language, what to do next, and lets them send the
 * profile for review again. Shows nothing for any other status.
 */
export const VerificationStatusNotice: React.FC<{ kind: ProfileKind; profile?: VerificationFields }> = ({ kind, profile }) => {
  const { t } = useI18n();
  const resubmit = useResubmitVerification(kind);
  if (profile?.verification_status !== 'rejected') return null;

  const { reason, step } = rejectionCopy(profile, t);

  const send = () =>
    resubmit.mutate(undefined, {
      onSuccess: () => toast.success(t('verificationNotice.sent')),
      onError: (error) => toast.error(apiErrorMessage(error, t)),
    });

  return (
    <Card className="border border-red-200 bg-red-50">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-red-800">
        <XCircle className="h-5 w-5" aria-hidden="true" />
        {t(`verificationNotice.title.${kind}`)}
      </h2>
      {reason && <p className="mt-2 text-base text-red-900">{t('verificationNotice.why', { reason })}</p>}
      <p className="mt-1 text-base text-gray-900">{step}</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Link
          to={EDIT_PATH[kind]}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-red-300 bg-white px-4 text-base font-semibold text-red-800"
        >
          <Pencil className="h-5 w-5" aria-hidden="true" />
          {t('verificationNotice.edit')}
        </Link>
        <Button loading={resubmit.isPending} onClick={send} icon={<Send className="h-5 w-5" aria-hidden="true" />}>
          {t('verificationNotice.send')}
        </Button>
      </div>
    </Card>
  );
};
