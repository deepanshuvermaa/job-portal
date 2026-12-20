import React from 'react';
import { ErrorState, PageHeader, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { useWorkerProfile } from '../features/worker/api';
import { WorkerProfileForm } from '../features/worker/components/WorkerProfileForm';
import { NextStepCard } from '../features/profile/components/NextStepCard';
import { goToField, useGoToRequestedField } from '../features/profile/fields';

export const WorkerProfileEdit: React.FC = () => {
  const { t } = useI18n();
  const profile = useWorkerProfile();
  useGoToRequestedField(Boolean(profile.data));

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('workerProfile.title')} backTo="/worker/dashboard" />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {profile.isPending && <SkeletonList count={2} />}
        {profile.isError && <ErrorState error={profile.error} title={t('workerProfile.loadError')} onRetry={() => profile.refetch()} />}
        {profile.data?.completion && <NextStepCard kind="worker" completion={profile.data.completion} onGo={goToField} />}
        {profile.data && <WorkerProfileForm profile={profile.data} />}
      </div>
    </div>
  );
};
