import React from 'react';
import { MailCheck } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';

/** "Acme invited you" on a feed card. */
export const InvitedLine: React.FC<{ employerName?: string }> = ({ employerName }) => {
  const { t } = useI18n();
  return (
    <p className="flex items-center gap-1.5 text-base font-semibold text-primary-800">
      <MailCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
      {employerName ? t('matching.invitedBy', { employer: employerName }) : t('matching.invitedByEmployer')}
    </p>
  );
};
