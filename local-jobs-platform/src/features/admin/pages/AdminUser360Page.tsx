import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ErrorState, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { AdminPage } from '../components/AdminPage';
import { DeleteUserDialog } from '../components/DeleteUserDialog';
import { AccountCard } from '../components/User360Account';
import { ProfileSection } from '../components/User360Profile';
import { ActivitySection, MeetingsSections, MoneySections, NotesSection, ReviewsSection, TrailSections, UnlocksSection } from '../components/User360Sections';
import { nameOf, useUser360 } from '../insight.api';

/** One person on one screen: profile, everything attached to them, and every action an admin can take. */
export const AdminUser360Page: React.FC = () => {
  const { t } = useI18n();
  const { userId = '' } = useParams();
  const user = useUser360(userId);
  const [deleting, setDeleting] = useState(false);

  return (
    <AdminPage
      title={t('adminUser.title')}
      actions={<Link to="/admin/users" className="inline-flex min-h-[44px] items-center gap-1 font-medium text-primary-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('adminUsers.title')}</Link>}
    >
      {user.isPending && <SkeletonList count={3} />}
      {user.isError && <ErrorState error={user.error} title={t('adminUser.loadError')} onRetry={() => user.refetch()} />}
      {user.isSuccess && (
        <div className="space-y-4">
          <AccountCard data={user.data} onDelete={() => setDeleting(true)} />
          <ProfileSection data={user.data} />
          <ActivitySection data={user.data} />
          <MeetingsSections data={user.data} />
          {user.data.account.role === 'employer' && <MoneySections data={user.data} />}
          <UnlocksSection data={user.data} />
          <ReviewsSection data={user.data} />
          <TrailSections data={user.data} />
          <NotesSection data={user.data} />
          <DeleteUserDialog target={deleting ? { userId, name: nameOf(user.data) } : null} onClose={() => setDeleting(false)} />
        </div>
      )}
    </AdminPage>
  );
};
