import React from 'react';
import toast from 'react-hot-toast';
import { Card, ErrorState, PageHeader, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { apiErrorMessage } from '../shared/lib/apiError';
import { useJobAlertPrefs, useSaveJobAlertPrefs } from '../features/worker/api';
import { JobAlertsForm } from '../features/worker/components/JobAlertsForm';

export const JobAlerts: React.FC = () => {
  const { t } = useI18n();
  const prefs = useJobAlertPrefs();
  const save = useSaveJobAlertPrefs();

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('jobAlerts.title')} subtitle={t('jobAlerts.subtitle')} backTo="/worker/dashboard" />
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-4">
        {prefs.isPending && <SkeletonList count={2} />}
        {prefs.isError && <ErrorState error={prefs.error} title={t('jobAlerts.loadError')} onRetry={() => prefs.refetch()} />}
        {prefs.data && (
          <JobAlertsForm
            initial={prefs.data}
            saving={save.isPending}
            onSave={(next) =>
              save.mutate(next, {
                onSuccess: () => toast.success(t('jobAlerts.saved')),
                onError: (error) => toast.error(apiErrorMessage(error, t)),
              })
            }
          />
        )}
        <Card>
          <h2 className="text-lg font-semibold text-gray-900">{t('jobAlerts.howTitle')}</h2>
          <p className="mt-1 text-base text-gray-700">{t('jobAlerts.howBody')}</p>
        </Card>
      </div>
    </div>
  );
};
