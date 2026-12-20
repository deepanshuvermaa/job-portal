import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { BellRing, Moon } from 'lucide-react';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useI18n } from '../../../shared/lib/i18n';
import { Card, Chip, ErrorState, PageHeader, SkeletonList } from '../../../shared/ui';
import { useNotificationPreferences, useSaveNotificationPreferences, type NotificationPreferences } from '../api';
import DevicePush from '../components/DevicePush';

type Channel = 'whatsapp' | 'push' | 'sms_fallback';

const CHANNELS: { key: Channel; label: string }[] = [
  { key: 'whatsapp', label: 'notifications.channelWhatsapp' },
  { key: 'push', label: 'notifications.channelPush' },
  { key: 'sms_fallback', label: 'notifications.channelSms' },
];

const QUIET_CHOICES = [
  { start: '21:00', end: '08:00', label: 'notifications.quietNight' },
  { start: '22:00', end: '07:00', label: 'notifications.quietLate' },
  { start: '23:00', end: '06:00', label: 'notifications.quietDeep' },
  { start: '00:00', end: '00:00', label: 'notifications.quietOff' },
];

export const NotificationSettings: React.FC = () => {
  const { t } = useI18n();
  const saved = useNotificationPreferences();
  const save = useSaveNotificationPreferences();
  // Changes show at once on top of the server copy and are saved after a short pause, so a burst of
  // taps is one request and one toast. A failed save drops the changes, which rolls the chips back.
  const [edits, setEdits] = useState<Partial<NotificationPreferences>>({});
  const pending = useRef<Partial<NotificationPreferences>>({});
  const timer = useRef<number | undefined>(undefined);
  const draft = saved.data ? { ...saved.data, ...edits } : null;

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const flush = (base: NotificationPreferences) => {
    const sent = pending.current;
    const settle = () => {
      if (pending.current === sent) {
        pending.current = {};
        setEdits({});
      }
    };
    save.mutate(
      { ...base, ...sent },
      {
        onSuccess: () => {
          settle();
          toast.success(t('notifications.saved'), { id: 'preferences-saved' });
        },
        onError: (error) => {
          pending.current = {};
          setEdits({});
          toast.error(apiErrorMessage(error, t));
        },
      },
    );
  };

  const change = (patch: Partial<NotificationPreferences>) => {
    if (!saved.data) return;
    const base = saved.data;
    pending.current = { ...pending.current, ...patch };
    setEdits(pending.current);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flush(base), 400);
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('notifications.settings')} backTo="/notifications" />
      <div className="mx-auto max-w-3xl space-y-4 px-4 pb-8 pt-4">
        {saved.isPending && <SkeletonList count={3} />}
        {saved.isError && <ErrorState error={saved.error} title={t('notifications.loadError')} onRetry={() => saved.refetch()} />}
        {draft && (
          <>
            <Card>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
                <BellRing className="h-5 w-5 text-primary-600" aria-hidden="true" />
                {t('notifications.prefsTitle')}
              </h2>
              <p className="mt-1 text-base text-gray-700">{t('notifications.prefsHint')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {CHANNELS.map(({ key, label }) => (
                  <Chip key={key} selected={draft[key]} onToggle={(next) => change({ [key]: next })}>
                    {t(label)}
                  </Chip>
                ))}
              </div>
            </Card>
            <Card>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
                <Moon className="h-5 w-5 text-primary-600" aria-hidden="true" />
                {t('notifications.quietTitle')}
              </h2>
              <p className="mt-1 text-base text-gray-700">{t('notifications.quietHint')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {QUIET_CHOICES.map((choice) => (
                  <Chip
                    key={choice.label}
                    selected={draft.quiet_start === choice.start && draft.quiet_end === choice.end}
                    onToggle={() => change({ quiet_start: choice.start, quiet_end: choice.end })}
                  >
                    {t(choice.label)}
                  </Chip>
                ))}
              </div>
            </Card>
            <DevicePush />
          </>
        )}
      </div>
    </div>
  );
};
