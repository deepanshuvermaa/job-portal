import React from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Search } from 'lucide-react';
import { Button, ButtonLink, ErrorState, PageHeader, SkeletonList, useConfirm } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { useAuthStore } from '../store/authStore';
import { useWorkerApplications } from '../features/applications/api';
import { useWorkerProfile } from '../features/worker/api';
import { WorkerInterviews } from '../features/interviews/components/WorkerInterviews';
import { HireRequests } from '../features/applications/components/HireRequests';
import { ReviewPromptSheet } from '../features/applications/components/ReviewPromptSheet';
import { IdCheckCard, ProfileMenu, ProfileSummary, RecentApplications } from '../features/worker/components/DashboardSections';
import { LanguageSetting } from '../features/account/components/LanguageSetting';
import { ProfileCompletionCard } from '../features/profile/components/ProfileCompletionCard';
import { VerificationStatusNotice } from '../features/profile/components/VerificationStatusNotice';

/** The worker's home and Profile tab: next step, ID status, applications, profile, and logout. */
export const WorkerDashboard: React.FC = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const confirmAction = useConfirm();
  const profile = useWorkerProfile();
  const applications = useWorkerApplications();
  const name = profile.data?.full_name;

  const logout = async () => {
    const ok = await confirmAction({
      title: t('workerDashboard.confirmLogoutTitle'),
      message: t('workerDashboard.confirmLogoutBody'),
      confirmLabel: t('workerDashboard.logout'),
      tone: 'danger',
    });
    if (!ok) return;
    useAuthStore.getState().logout();
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader
        title={name ? t('workerDashboard.greeting', { name }) : t('workerDashboard.greetingNoName')}
        subtitle={t('workerDashboard.subtitle')}
        showBack={false}
      />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        <ButtonLink to="/worker/jobs" size="xl" fullWidth icon={<Search className="h-5 w-5" aria-hidden="true" />}>
          {t('workerDashboard.findJobs')}
        </ButtonLink>
        {profile.isPending && <SkeletonList count={2} />}
        {profile.isError && <ErrorState error={profile.error} title={t('workerDashboard.loadError')} onRetry={() => profile.refetch()} />}
        {applications.data && <HireRequests applications={applications.data.items} />}
        <WorkerInterviews limit={2} />
        <VerificationStatusNotice kind="worker" profile={profile.data} />
        {profile.data && <IdCheckCard status={profile.data.verification_status} />}
        {profile.data && <ProfileCompletionCard kind="worker" completion={profile.data.completion} />}
        {applications.data && <RecentApplications items={applications.data.items} />}
        {applications.isError && <ErrorState compact error={applications.error} onRetry={() => applications.refetch()} />}
        {profile.data && <ProfileSummary profile={profile.data} />}
        <ProfileMenu />
        <LanguageSetting />
        <Button variant="outline" fullWidth onClick={logout} icon={<LogOut className="h-5 w-5" aria-hidden="true" />} className="text-red-700">
          {t('workerDashboard.logout')}
        </Button>
      </div>
      <ReviewPromptSheet />
    </div>
  );
};
