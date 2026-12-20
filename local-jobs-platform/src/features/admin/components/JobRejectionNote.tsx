import React from 'react';
import { useI18n } from '../../../shared/lib/i18n';

/** What the employer reads on a job an admin rejected: the reason in their language, the team's note, and what to do next. */
export const JobRejectionNote: React.FC<{ job: { status?: string; rejection_reason?: string | null; rejection_note?: string | null } }> = ({ job }) => {
  const { t } = useI18n();
  if (job.status !== 'cancelled' || !job.rejection_reason) return null;
  return (
    <div className="mt-3 rounded-lg bg-red-50 p-3 text-base text-red-900">
      <p className="font-semibold">{t('jobRejection.line', { reason: t(`rejectionReasons.${job.rejection_reason}`) })}</p>
      {job.rejection_note && <p>{t('jobRejection.note', { note: job.rejection_note })}</p>}
      <p>{t('jobRejection.fix')}</p>
    </div>
  );
};
