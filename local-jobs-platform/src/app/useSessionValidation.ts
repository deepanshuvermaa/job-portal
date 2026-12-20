import { useCallback, useEffect, useRef } from 'react';
import { isAxiosError } from 'axios';
import { useAuthStore } from '../store/authStore';
import { loadCurrentUser } from '../services/auth';

/** Re-check the session when the user comes back to the app, but not more than this often. */
export const SESSION_CHECK_INTERVAL_MS = 5 * 60_000;

/**
 * Loads the current user on start-up and re-validates on focus, visibility and reconnect,
 * throttled to SESSION_CHECK_INTERVAL_MS. Listeners are registered once per signed-in session.
 */
export function useSessionValidation() {
  const token = useAuthStore((s) => s.token);
  const lastCheck = useRef(0);
  const inFlight = useRef(false);
  const started = useRef(false);

  const validate = useCallback(async (force: boolean) => {
    const { token: current, user, setUser, setLoading, logout } = useAuthStore.getState();
    if (!current || inFlight.current) return;
    if (!force && Date.now() - lastCheck.current < SESSION_CHECK_INTERVAL_MS) return;
    inFlight.current = true;
    if (!user) setLoading(true);
    try {
      setUser(await loadCurrentUser());
      lastCheck.current = Date.now();
    } catch (error) {
      // A 401 here means the refresh interceptor already gave up; network errors keep the session.
      if (isAxiosError(error) && error.response?.status === 401) logout();
    } finally {
      inFlight.current = false;
      if (!user) useAuthStore.getState().setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    if (started.current) {
      // A token that appears after start-up comes from a fresh login, which already loaded the user.
      lastCheck.current = Date.now();
    } else {
      started.current = true;
      void validate(true);
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') void validate(false);
    };
    const onOnline = () => void validate(false);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onOnline);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onOnline);
      window.removeEventListener('online', onOnline);
    };
  }, [token, validate]);
}
