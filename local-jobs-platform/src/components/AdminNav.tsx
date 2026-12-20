import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useI18n } from '../shared/lib/i18n';
import { cn } from '../shared/lib/cn';
import { useConfirm } from '../shared/ui';
import { activeTab, isAdminRoute } from '../app/navigation';
import { useAdminMe } from '../features/admin/api';
import { ADMIN_TABS } from '../features/admin/nav';
import { LanguageToggle } from '../features/auth/components/LanguageToggle';

/**
 * The admin shell's navigation: a fixed sidebar on desktop and a scrolling top bar on a phone.
 * Admin pages leave room for the sidebar with `lg:pl-60` (see AdminPage).
 */
const AdminNavBar: React.FC = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const permissions = useAdminMe().data?.permissions;
  const tabs = ADMIN_TABS.filter((tab) => permissions?.includes(tab.permission) ?? tab.permission === 'dashboard.view');
  const current = activeTab(tabs, pathname);

  const logOut = async () => {
    const ok = await confirmAction({ title: t('nav.logoutTitle'), message: t('nav.logoutBody'), confirmLabel: t('nav.logout'), tone: 'danger' });
    if (!ok) return;
    useAuthStore.getState().logout();
    navigate('/', { replace: true });
  };

  return (
    <nav
      aria-label={t('nav.adminMenu')}
      className="sticky top-0 z-40 border-b border-gray-200 bg-white lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-60 lg:flex-col lg:border-b-0 lg:border-r"
    >
      <p className="hidden px-5 py-5 text-lg font-semibold text-gray-900 lg:block">{t('adminNav.brand')}</p>
      <div className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-2 lg:mx-0 lg:max-w-none lg:flex-1 lg:flex-col lg:items-stretch lg:gap-1 lg:overflow-visible lg:px-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.to === current;
          return (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-[48px] shrink-0 items-center gap-2 border-b-2 px-3 text-base lg:rounded-lg lg:border-b-0',
                active
                  ? 'border-primary-600 font-semibold text-primary-700 lg:bg-primary-50'
                  : 'border-transparent font-medium text-gray-700 hover:text-gray-900 lg:hover:bg-gray-100'
              )}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              {t(tab.labelKey)}
            </Link>
          );
        })}
        <div className="ml-auto shrink-0 lg:ml-0 lg:mt-auto lg:px-3">
          <LanguageToggle />
        </div>
        <button
          type="button"
          onClick={logOut}
          className="inline-flex min-h-[48px] shrink-0 items-center gap-2 px-3 text-base font-medium text-red-700 lg:rounded-lg lg:hover:bg-red-50"
        >
          <LogOut className="h-5 w-5" aria-hidden="true" />
          {t('nav.logout')}
        </button>
      </div>
    </nav>
  );
};

export const AdminNav: React.FC = () => {
  const { pathname } = useLocation();
  const isAdmin = useAuthStore((s) => s.isAuthenticated && s.user?.role === 'admin');
  if (!isAdmin || !isAdminRoute(pathname)) return null;
  return <AdminNavBar />;
};
