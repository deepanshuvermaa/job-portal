import admin from 'firebase-admin';
import { NotifyError, type Notifier } from './types';
import { initFirebase } from '../auth/firebase';

/** The slice of firebase-admin messaging we use; injected in tests. */
export interface PushSender {
  sendEachForMulticast(message: {
    tokens: string[];
    data: Record<string, string>;
  }): Promise<{ responses: { success: boolean; error?: { code?: string } }[] }>;
}

const DEAD_TOKEN_CODES = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'];

/**
 * Web push through FCM. Data-only messages: the service worker draws the notification, so the
 * title and body arrive in the user's language exactly once.
 */
export function fcmNotifier(sender: PushSender = lazyAdminSender()): Notifier {
  return {
    channel: 'push',
    async send(to, message) {
      if (to.pushTokens.length === 0) throw new NotifyError('push', 'no registered device');
      const { responses } = await sender.sendEachForMulticast({
        tokens: to.pushTokens,
        data: { title: message.title, body: message.body, url: message.link },
      });
      const invalidTokens = to.pushTokens.filter((_, i) => DEAD_TOKEN_CODES.includes(responses[i]?.error?.code ?? ''));
      if (!responses.some(r => r.success)) throw new NotifyError('push', 'no device accepted the message', invalidTokens);
      return { invalidTokens };
    },
  };
}

function lazyAdminSender(): PushSender {
  return {
    sendEachForMulticast: message => {
      initFirebase();
      return admin.messaging().sendEachForMulticast(message);
    },
  };
}
