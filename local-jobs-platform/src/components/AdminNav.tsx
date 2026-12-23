import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useI18n } from '../shared/lib/i18n';
import { cn } from '../shared/lib/cn';
import { useConfirm } from '../shared/ui';
import { activeTab, isAdminRoute } from '../app/navigation';
import { useAdminMe } from '../features/admin/api';
import { ADMIN_TABS } from '../features/admin/nav';
import { LanguageToggle } from '../features/auth/components/LanguageToggle';

const MENU_ID = 'admin-menu';

/**
 * The admin shell's navigation: a fixed sidebar on desktop. On a phone, a bar with the current section and a Menu
 * button that opens every section at once as large tiles, because a scrolling strip hid most of them off-screen.
 * Admin pages leave room for the sidebar with `lg:pl-60` (see AdminPage).
 */
const AdminNavBar: React.FC = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { t } = useI18n();
  const confirmAction = useConfirm();
  // The phone menu is open for the screen it was opened on, so moving to another screen closes it; Escape closes it too.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const permissions = useAdminMe().data?.permissions;
  const tabs = ADMIN_TABS.filter((tab) => permissions?.includes(tab.permission) ?? tab.permission === 'dashboard.view');
  const current = activeTab(tabs, pathname);
  const currentTab = tabs.find((tab) => tab.to === current);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenAt(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const logOut = async () => {
    const ok = await confirmAction({ title: t('nav.logoutTitle'), message: t('nav.logoutBody'), confirmLabel: t('nav.logout'), tone: 'danger' });
    if (!ok) return;
    useAuthStore.getState().logout();
    navigate('/', { replace: true });
  };

  const links = (variant: 'sidebar' | 'menu') =>
    tabs.map((tab) => {
      const Icon = tab.icon;
      const active = tab.to === current;
      return (
        <Link
          key={tab.to}
          to={tab.to}
          aria-current={active ? 'page' : undefined}
          className={cn(
            variant === 'sidebar'
              ? 'inline-flex min-h-[48px] items-center gap-2 rounded-lg px-3 text-base'
              : 'flex min-h-[72px] flex-col items-start justify-center gap-1 rounded-xl border px-3 py-2 text-base',
            active
              ? 'border-primary-600 bg-primary-50 font-semibold text-primary-700'
              : 'border-gray-200 font-medium text-gray-800 hover:bg-gray-100'
          )}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
          {t(tab.labelKey)}
        </Link>
      );
    });

  const logOutButton = (
    <button type="button" onClick={logOut} className="inline-flex min-h-[48px] items-center gap-2 rounded-lg px-3 text-base font-medium text-red-700 hover:bg-red-50">
      <LogOut className="h-5 w-5" aria-hidden="true" />
      {t('nav.logout')}
    </button>
  );

  return (
    <nav aria-label={t('nav.adminMenu')} className="sticky top-0 z-40 border-b border-gray-200 bg-white lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-60 lg:flex-col lg:border-b-0 lg:border-r">
      {/* Phone: where you are, and one button to everything else. */}
      <div className="flex min-h-[56px] items-center gap-2 px-3 lg:hidden">
        <span className="min-w-0 flex-1 truncate text-lg font-semibold text-gray-900">{currentTab ? t(currentTab.labelKey) : t('adminNav.brand')}</span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={MENU_ID}
          onClick={() => setOpenAt(open ? null : pathname)}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-gray-300 px-4 text-base font-semibold text-gray-900"
        >
          {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          {t(open ? 'adminNav.close' : 'adminNav.menu')}
        </button>
      </div>
      {open && (
        <div id={MENU_ID} className="max-h-[calc(100vh-56px)] overflow-y-auto border-t border-gray-200 px-3 pb-4 pt-3 lg:hidden">
          <div className="grid grid-cols-2 gap-2">{links('menu')}</div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
            <LanguageToggle />
            {logOutButton}
          </div>
        </div>
      )}

      {/* Desktop: the full sidebar. */}
      <p className="hidden px-5 py-5 text-lg font-semibold text-gray-900 lg:block">{t('adminNav.brand')}</p>
      <div className="hidden lg:flex lg:flex-1 lg:flex-col lg:gap-1 lg:px-3">
        {links('sidebar')}
        <div className="mt-auto px-3">
          <LanguageToggle />
        </div>
        {logOutButton}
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
