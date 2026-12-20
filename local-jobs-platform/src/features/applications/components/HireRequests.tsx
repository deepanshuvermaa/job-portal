import React from 'react';
import { Card } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { WITHDRAWABLE, type WorkerApplication } from '../api';
import { HirePanel } from './HirePanel';

/** Employers who said yes and are waiting for this worker's answer, surfaced on the home screen. */
export const HireRequests: React.FC<{ applications: WorkerApplication[] }> = ({ applications }) => {
  const { t } = useI18n();
  const asked = applications.filter(
    (a) => a.hire_confirmed_by_employer_at && !a.hire_confirmed_by_worker_at && WITHDRAWABLE.includes(a.status)
  );
  if (asked.length === 0) return null;
  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold text-gray-900">{t('hire.requestsTitle')}</h2>
      <div className="space-y-3">
        {asked.map((application) => (
          <HirePanel key={application.id} side="worker" application={application} counterpart={application.jobs?.employer_name || t('myApplications.employer')} jobTitle={application.jobs?.title} />
        ))}
      </div>
    </Card>
  );
};
