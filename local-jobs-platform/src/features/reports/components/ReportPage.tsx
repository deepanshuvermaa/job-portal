import React from 'react';
import { PageHeader } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { useSafeBack } from '../../../shared/lib/useSafeBack';
import type { ReportReason } from '../api';
import { ReportForm, type ReportTarget } from './ReportForm';

/** Shared shell for /report/job/:id and /report/user/:id. */
export const ReportPage: React.FC<{ target: ReportTarget; reasons: ReportReason[] }> = ({ target, reasons }) => {
  const { t } = useI18n();
  // Return to where the report started; a deep link has no in-app history, so go home instead.
  const done = useSafeBack();

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t(target.kind === 'job' ? 'reportForm.jobTitle' : 'reportForm.userTitle')} />
      <div className="mx-auto max-w-2xl px-4 py-5">
        <ReportForm target={target} reasons={reasons} onDone={done} />
      </div>
    </div>
  );
};
