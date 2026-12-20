import type { AppConfig } from '../config';
import { consoleNotifier } from './console.notifier';
import { fcmNotifier } from './fcm.notifier';
import { msg91Notifier } from './sms.notifier';
import type { Notifier } from './types';
import { whatsappNotifier } from './whatsapp.notifier';

/** The adapters NOTIFY_CHANNELS enables. Production config guarantees each one's credentials are present. */
export function buildNotifiers(config: AppConfig): Notifier[] {
  return config.NOTIFY_CHANNELS.flatMap((channel): Notifier[] => {
    switch (channel) {
      case 'console':
        return [consoleNotifier];
      case 'fcm':
        return [fcmNotifier()];
      case 'whatsapp':
        return config.WHATSAPP_TOKEN && config.WHATSAPP_PHONE_ID
          ? [whatsappNotifier({ token: config.WHATSAPP_TOKEN, phoneId: config.WHATSAPP_PHONE_ID, apiBase: config.WHATSAPP_API_BASE })]
          : [];
      case 'sms':
        return config.MSG91_AUTH_KEY && config.MSG91_TEMPLATE_ID
          ? [msg91Notifier({ authKey: config.MSG91_AUTH_KEY, templateId: config.MSG91_TEMPLATE_ID, apiBase: config.MSG91_API_BASE })]
          : [];
    }
  });
}
