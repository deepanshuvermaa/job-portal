import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { useI18n } from '../shared/lib/i18n';
import { cn } from '../shared/lib/cn';
import { NAV_TABS, activeTab, isAppRoute } from '../app/navigation';

export const BottomNav: React.FC = () => {
  const { pathname } = useLocation();
  const { t } = useI18n();
  const role = useAuthStore((s) => (s.isAuthenticated ? s.user?.role : undefined));

  if (!role || role === 'admin' || !isAppRoute(pathname)) return null;
  const tabs = NAV_TABS[role];
  const current = activeTab(tabs, pathname);

  return (
    <nav aria-label={t('nav.main')} className="fixed bottom-0 left-0 right-0 z-50 border-t border-gray-200 bg-white safe-area-bottom">
      <ul className="mx-auto flex h-16 max-w-lg items-stretch">
        {tabs.map((tab) => {
          const active = tab.to === current;
          const Icon = tab.icon;
          return (
            <li key={tab.to} className="flex-1">
              <Link
                to={tab.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-full min-w-[44px] flex-col items-center justify-center gap-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500',
                  active ? 'text-primary-700' : 'text-gray-600'
                )}
              >
                <Icon className="h-6 w-6" strokeWidth={active ? 2.25 : 1.75} aria-hidden="true" />
                <span className={cn('text-sm leading-tight text-center', active ? 'font-semibold' : 'font-medium')}>{t(tab.labelKey)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
