import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Smartphone } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';
import { Button, Card } from '../../../shared/ui';
import { disablePush, enablePush, pushState, type PushState } from '../pushRegistration';

const MESSAGE: Record<PushState, string> = {
  on: 'notifications.deviceOn',
  blocked: 'notifications.deviceBlocked',
  unsupported: 'notifications.deviceUnsupported',
  off: 'notifications.promptTitle',
};

/** Turns notifications on or off for this phone; the other settings apply to the account. */
const DevicePush: React.FC = () => {
  const { t } = useI18n();
  const [state, setState] = useState<PushState>(pushState);
  const [busy, setBusy] = useState(false);

  const change = async (action: () => Promise<PushState>, success: string) => {
    setBusy(true);
    try {
      setState(await action());
      toast.success(t(success));
    } catch {
      toast.error(t('notifications.deviceError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
        <Smartphone className="h-5 w-5 text-primary-600" aria-hidden="true" />
        {t('notifications.deviceTitle')}
      </h2>
      <p className="mt-1 text-base text-gray-700">{t(MESSAGE[state])}</p>
      {state === 'off' && (
        <Button className="mt-3" variant="secondary" loading={busy} onClick={() => change(enablePush, 'notifications.deviceEnabled')}>
          {t('notifications.deviceTurnOn')}
        </Button>
      )}
      {state === 'on' && (
        <Button className="mt-3" variant="outline" loading={busy} onClick={() => change(disablePush, 'notifications.deviceDisabled')}>
          {t('notifications.deviceTurnOff')}
        </Button>
      )}
    </Card>
  );
};

export default DevicePush;
