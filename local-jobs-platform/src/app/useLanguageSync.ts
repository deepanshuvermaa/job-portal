import { useEffect } from 'react';
import { api } from '../services/api';
import { useAppStore } from '../store/appStore';
import { useAuthStore } from '../store/authStore';

const syncedKey = (userId: string) => `lj:language-synced:${userId}`;

/**
 * Every message a person gets (WhatsApp, push, SMS, the inbox) is written in the language saved on
 * their account. This keeps that in step with the language they use the app in: once after sign-in
 * and again whenever they switch. The last value saved is remembered per user, so an ordinary page
 * load sends nothing; a failed save is simply tried again on the next load.
 */
export function useLanguageSync(): void {
  const userId = useAuthStore((s) => s.user?.id);
  const language = useAppStore((s) => s.language);

  useEffect(() => {
    if (!userId || localStorage.getItem(syncedKey(userId)) === language) return;
    api
      .put('/api/account/language', { language })
      .then(() => localStorage.setItem(syncedKey(userId), language))
      .catch(() => undefined);
  }, [userId, language]);
}
