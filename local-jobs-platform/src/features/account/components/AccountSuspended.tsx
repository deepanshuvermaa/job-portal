import React from 'react';
import { Mail, Phone, ShieldAlert } from 'lucide-react';
import { SUPPORT } from '../../../config/support';
import { useI18n } from '../../../shared/lib/i18n';
import { Button, buttonClasses } from '../../../shared/ui';
import { useAuthStore } from '../../../store/authStore';

/**
 * Replaces the whole app when the server says the signed-in account is banned (W-09). Nothing behind it can
 * work, so there is no retry: only support and a way to leave a shared phone.
 */
export const AccountSuspended: React.FC = () => {
  const { t } = useI18n();
  const leaveTo = (path: string) => {
    useAuthStore.getState().logout();
    window.location.assign(`${(import.meta.env.BASE_URL || '/').replace(/\/$/, '')}${path}`);
  };
  // While signed in, every screen shows this one, so the contact page is only reachable after logging out.
  const noContact = !SUPPORT.phone && !SUPPORT.email;

  return (
    <main role="alert" className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-6 py-10 text-center">
      <ShieldAlert className="mx-auto h-12 w-12 text-red-600" aria-hidden="true" />
      <h1 className="text-2xl font-semibold text-gray-900">{t('suspended.title')}</h1>
      <p className="text-base text-gray-700">{t('suspended.body')}</p>
      {SUPPORT.phone && (
        <a href={`tel:${SUPPORT.phone}`} className={buttonClasses({ variant: 'outline', size: 'lg', fullWidth: true })}>
          <Phone className="h-4 w-4" aria-hidden="true" />
          {t('suspended.callSupport')}: {SUPPORT.phone}
        </a>
      )}
      {SUPPORT.email && (
        <a href={`mailto:${SUPPORT.email}`} className={buttonClasses({ variant: 'outline', size: 'lg', fullWidth: true })}>
          <Mail className="h-4 w-4" aria-hidden="true" />
          {t('suspended.emailSupport')}: {SUPPORT.email}
        </a>
      )}
      {noContact && (
        <Button size="lg" variant="outline" fullWidth onClick={() => leaveTo('/contact')}>
          {t('suspended.contactPage')}
        </Button>
      )}
      <Button size="lg" fullWidth onClick={() => leaveTo('/')}>
        {t('suspended.logout')}
      </Button>
    </main>
  );
};
