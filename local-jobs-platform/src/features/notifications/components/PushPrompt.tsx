import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Bell, X } from 'lucide-react';
import { isAppRoute } from '../../../app/navigation';
import { useI18n } from '../../../shared/lib/i18n';
import { Button } from '../../../shared/ui';
import { useAuthStore } from '../../../store/authStore';
import { useWorkerApplications } from '../../applications/api';
import { useEmployerJobs } from '../../jobs/api';
import { dismissPrompt, enablePush, promptDismissedRecently, pushState } from '../pushRegistration';

interface CardProps {
  messageKey: 'notifications.promptWorker' | 'notifications.promptEmployer';
}

const PushCard: React.FC<CardProps> = ({ messageKey }) => {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);

  const close = () => {
    dismissPrompt();
    setHidden(true);
  };
  const turnOn = async () => {
    setBusy(true);
    try {
      if ((await enablePush()) === 'on') toast.success(t('notifications.deviceEnabled'));
      setHidden(true);
    } catch {
      toast.error(t('notifications.deviceError'));
    } finally {
      setBusy(false);
    }
  };

  if (hidden) return null;
  return (
    <div role="region" aria-label={t('notifications.promptTitle')} className="fixed inset-x-3 bottom-24 z-[60] mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-4 shadow-lg">
      <div className="flex items-start gap-3">
        <Bell className="mt-1 h-6 w-6 shrink-0 text-primary-600" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-gray-900">{t('notifications.promptTitle')}</p>
          <p className="mt-1 text-base text-gray-700">{t(messageKey)}</p>
        </div>
        <button type="button" onClick={close} aria-label={t('ui.close')} className="-mr-2 -mt-2 inline-flex h-11 w-11 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="ghost" onClick={close} className="flex-1">
          {t('notifications.promptLater')}
        </Button>
        <Button onClick={turnOn} loading={busy} className="flex-1">
          {t('notifications.promptYes')}
        </Button>
      </div>
    </div>
  );
};

/** Each gate calls one hook, so a worker never fetches employer data and vice versa. */
const WorkerGate: React.FC = () => {
  const applications = useWorkerApplications();
  return (applications.data?.total ?? 0) > 0 ? <PushCard messageKey="notifications.promptWorker" /> : null;
};

const EmployerGate: React.FC = () => {
  const jobs = useEmployerJobs();
  return (jobs.data?.total ?? 0) > 0 ? <PushCard messageKey="notifications.promptEmployer" /> : null;
};

/**
 * Asks for notification permission only once the user has done the thing worth hearing about:
 * a worker's first application or an employer's first job. Never on first load; dismissible.
 */
const PushPrompt: React.FC = () => {
  const { pathname } = useLocation();
  const role = useAuthStore((s) => s.user?.role);
  if (!isAppRoute(pathname) || pushState() !== 'off' || promptDismissedRecently()) return null;
  if (role === 'worker') return <WorkerGate />;
  if (role === 'employer') return <EmployerGate />;
  return null;
};

export default PushPrompt;
