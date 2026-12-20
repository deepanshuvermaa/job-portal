import React from 'react';

import { Home, MapPinOff, Search } from 'lucide-react';
import { ButtonLink } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { roleHome } from '../shared/lib/routes';
import { useAuthStore } from '../store/authStore';

export const NotFound: React.FC = () => {
  const { t } = useI18n();
  const role = useAuthStore((s) => s.user?.role);

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 text-center">
        <MapPinOff className="mx-auto h-12 w-12 text-gray-500" aria-hidden="true" />
        <h1 className="mt-3 text-2xl font-semibold text-gray-900">{t('notFound.title')}</h1>
        <p className="mt-1 text-base text-gray-700">{t('notFound.body')}</p>
        <div className="mt-6 flex flex-col gap-3">
          {role ? (
            <ButtonLink to={roleHome(role)} replace size="xl" fullWidth icon={<Home className="h-5 w-5" aria-hidden="true" />}>
              {t('notFound.goDashboard')}
            </ButtonLink>
          ) : (
            <>
              <ButtonLink to="/" replace size="xl" fullWidth icon={<Home className="h-5 w-5" aria-hidden="true" />}>
                {t('notFound.goHome')}
              </ButtonLink>
              <ButtonLink to="/jobs" variant="outline" fullWidth icon={<Search className="h-5 w-5" aria-hidden="true" />}>
                {t('notFound.findJobs')}
              </ButtonLink>
            </>
          )}
        </div>
      </div>
    </main>
  );
};
