import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, MapPin } from 'lucide-react';
import { Card, ErrorState, PageHeader, SkeletonList, StatusBadge, useConfirm } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { useAuthStore } from '../store/authStore';
import { useEmployerProfile, type EmployerProfile as Profile } from '../features/employer/api';
import { LanguageSetting } from '../features/account/components/LanguageSetting';
import { VerificationStatusNotice } from '../features/profile/components/VerificationStatusNotice';
import { ReverificationNotice } from '../features/account/components/ReverificationNotice';
import { AccountMenu } from '../features/employer/components/AccountMenu';
import { BusinessDetails } from '../features/employer/components/BusinessDetails';
import { sizedImageUrl } from '../shared/lib/imageUrl';

const BusinessHeader: React.FC<{ profile: Profile }> = ({ profile }) => {
  const logo = profile.company_logo_url || profile.profile_photo_url;
  return (
    <Card>
      <div className="flex items-start gap-4">
        {logo ? (
          <img src={sizedImageUrl(logo, 72)} alt="" width={72} height={72} className="h-[72px] w-[72px] shrink-0 rounded-lg border border-gray-200 object-cover" />
        ) : (
          <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-lg bg-primary-50" aria-hidden="true">
            <Building2 className="h-9 w-9 text-primary-600" />
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-gray-900">{profile.business_name}</h2>
          {profile.verification_status && <StatusBadge kind="verification" status={profile.verification_status} size="sm" className="mt-1" />}
          {(profile.city || profile.state) && (
            <p className="mt-2 flex items-center gap-1.5 text-base text-gray-700">
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {[profile.city, profile.state].filter(Boolean).join(', ')}
            </p>
          )}
        </div>
      </div>
      <ReverificationNotice needed={profile.reverification_needed} />
    </Card>
  );
};

/** The employer Account tab: business summary, account menu, details and Logout. */
export const EmployerProfile: React.FC = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const confirmAction = useConfirm();
  const profile = useEmployerProfile();

  const logout = async () => {
    const ok = await confirmAction({
      title: t('employerProfile.confirmLogoutTitle'),
      message: t('employerProfile.confirmLogoutBody'),
      confirmLabel: t('employerProfile.logout'),
      tone: 'danger',
    });
    if (!ok) return;
    useAuthStore.getState().logout();
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('employerProfile.title')} showBack={false} />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {profile.isPending && <SkeletonList count={2} />}
        {profile.isError && <ErrorState error={profile.error} title={t('employerProfile.loadError')} onRetry={() => profile.refetch()} />}
        {profile.data && <BusinessHeader profile={profile.data} />}
        <VerificationStatusNotice kind="employer" profile={profile.data} />
        <AccountMenu onLogout={logout} />
        <LanguageSetting />
        {profile.data && <BusinessDetails profile={profile.data} />}
      </div>
    </div>
  );
};
