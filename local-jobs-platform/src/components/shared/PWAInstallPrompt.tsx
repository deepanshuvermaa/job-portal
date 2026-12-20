import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, X } from 'lucide-react';
import { useI18n } from '../../shared/lib/i18n';
import { isAppRoute } from '../../app/navigation';

const DISMISS_KEY = 'pwa-install-dismissed';
const DISMISS_DAYS = 7;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const dismissedRecently = () => {
  const dismissed = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
  return Date.now() - dismissed < DISMISS_DAYS * 24 * 60 * 60 * 1000;
};

/** Offered on signed-in app screens on phones only, never over the landing page. */
const PWAInstallPrompt: React.FC = () => {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (window.innerWidth >= 768 || dismissedRecently()) return;
    const handler = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (!deferred || !isAppRoute(pathname)) return null;

  const install = async () => {
    await deferred.prompt();
    await deferred.userChoice;
    setDeferred(null);
  };

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, Date.now().toString());
    setDeferred(null);
  };

  return (
    <div role="region" aria-label={t('ui.installTitle')} className="fixed inset-x-0 top-0 z-[70] bg-primary-700 px-4 py-2 text-white shadow-lg">
      <div className="mx-auto flex max-w-lg items-center gap-3">
        <Download className="h-5 w-5 shrink-0" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-base">{t('ui.installTitle')}</p>
        <button type="button" onClick={install} className="min-h-[44px] rounded-lg bg-white px-4 text-base font-semibold text-primary-700">
          {t('ui.install')}
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('ui.close')}
          className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-primary-600"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

export default PWAInstallPrompt;
