import { getServiceWorkerRegistration } from '../../app/serviceWorker';
import { firebaseConfig } from '../../config/firebase';
import { registerPushToken, removePushToken } from './api';

const TOKEN_KEY = 'push-token';
const PROMPT_DISMISSED_KEY = 'push-prompt-dismissed';
const DISMISS_DAYS = 14;

/** The Web Push key pair's public half from Firebase console, Cloud Messaging. Without it push stays off. */
const vapidKey = (): string | undefined => import.meta.env.VITE_FIREBASE_VAPID_KEY || undefined;

export type PushState = 'unsupported' | 'blocked' | 'off' | 'on';

export function pushState(): PushState {
  if (!vapidKey() || !('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && localStorage.getItem(TOKEN_KEY) ? 'on' : 'off';
}

export function promptDismissedRecently(): boolean {
  const dismissed = Number(localStorage.getItem(PROMPT_DISMISSED_KEY) ?? 0);
  return Date.now() - dismissed < DISMISS_DAYS * 24 * 3600 * 1000;
}

export const dismissPrompt = () => localStorage.setItem(PROMPT_DISMISSED_KEY, String(Date.now()));

/** Loaded on demand: the messaging SDK is only needed once the user says yes. */
async function messaging() {
  const [appSdk, messagingSdk] = await Promise.all([import('firebase/app'), import('firebase/messaging')]);
  const app = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(firebaseConfig);
  return { sdk: messagingSdk, instance: messagingSdk.getMessaging(app) };
}

/** Asks the browser, then stores the device's FCM token on the server. Returns the resulting state. */
export async function enablePush(): Promise<PushState> {
  const key = vapidKey();
  const registration = await getServiceWorkerRegistration();
  if (!key || !registration) return 'unsupported';
  if ((await Notification.requestPermission()) !== 'granted') return pushState();
  const { sdk, instance } = await messaging();
  const token = await sdk.getToken(instance, { vapidKey: key, serviceWorkerRegistration: registration });
  await registerPushToken(token);
  localStorage.setItem(TOKEN_KEY, token);
  return 'on';
}

/**
 * Stops push on this device: the server forgets its token and Firebase deletes it. Sign-out passes the outgoing
 * session's `authToken`, because the store has already cleared it by the time the request goes out.
 */
export async function disablePush(authToken?: string): Promise<PushState> {
  const token = localStorage.getItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
  if (token) {
    await removePushToken(token, authToken);
    const { sdk, instance } = await messaging();
    await sdk.deleteToken(instance);
  }
  return pushState();
}
