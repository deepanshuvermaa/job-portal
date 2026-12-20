import React from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { LogOut, ShieldOff } from 'lucide-react';
import { Button, PageSkeleton } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { useAuthStore } from '../../../store/authStore';
import { useAdminMe } from '../api';

/** An admin account the owner has not given a role yet: say so once, with a way out, instead of a wall of failed screens. */
const NoAdminRole: React.FC = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const signOut = () => {
    useAuthStore.getState().logout();
    navigate('/admin/login', { replace: true });
  };
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-6 py-10 text-center">
      <ShieldOff className="mx-auto h-12 w-12 text-gray-500" aria-hidden="true" />
      <h1 className="text-2xl font-semibold text-gray-900">{t('adminAccess.noRoleTitle')}</h1>
      <p className="text-base text-gray-700">{t('adminAccess.noRoleBody')}</p>
      <Button size="xl" fullWidth onClick={signOut} icon={<LogOut className="h-5 w-5" aria-hidden="true" />}>
        {t('adminAccess.signOut')}
      </Button>
    </main>
  );
};

/** Wraps every admin screen, so none of them loads (and fails) for an admin without a role. */
export const AdminRoleGate: React.FC = () => {
  const me = useAdminMe();
  if (me.isPending) return <PageSkeleton />;
  if (me.data && me.data.role === null) return <NoAdminRole />;
  return <Outlet />;
};
