import React from 'react';
import { ErrorState, PageHeader, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { useEmployerProfile } from '../features/employer/api';
import { ProfileEditForm } from '../features/employer/components/ProfileEditForm';
import { NextStepCard } from '../features/profile/components/NextStepCard';
import { goToField, useGoToRequestedField } from '../features/profile/fields';

export const EmployerProfileEdit: React.FC = () => {
  const { t } = useI18n();
  const profile = useEmployerProfile();
  useGoToRequestedField(Boolean(profile.data));

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('employerProfile.editTitle')} backTo="/employer/profile" />
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-4">
        {profile.isPending && <SkeletonList count={3} />}
        {profile.isError && <ErrorState error={profile.error} title={t('employerProfile.loadError')} onRetry={() => profile.refetch()} />}
        {profile.data?.completion && <NextStepCard kind="employer" completion={profile.data.completion} onGo={goToField} />}
        {profile.data && <ProfileEditForm profile={profile.data} />}
      </div>
    </div>
  );
};
