import type { QueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { onSignOut, useAuthStore } from '../store/authStore';

/**
 * What must happen whenever a session ends, however it ends (Log out, a ban, a refresh the server rejects):
 * - #1: the query cache is dropped, so the next person on a shared phone never sees the last one's applicants,
 *   phone numbers or messages. Also when a different user signs in without logging out first.
 * - #2: push is switched off for this device, so its notifications stop going to the old account.
 * - L1's POST /api/auth/logout ends the session on the server (every refresh token stops working).
 * The last two use the outgoing access token and are best effort: never awaited, never retried, never refreshed
 * for (a 401 is ignored). The local logout has already happened.
 */
export function installSessionCleanup(queryClient: QueryClient): () => void {
  const stopListening = onSignOut(({ token }) => {
    const authToken = token ?? undefined;
    // Loaded only when needed: the push code pulls in the Firebase messaging SDK.
    void import('../features/notifications/pushRegistration').then(({ disablePush }) => disablePush(authToken)).catch(() => undefined);
    if (authToken) void api.post('/api/auth/logout', undefined, { headers: { Authorization: `Bearer ${authToken}` } }).catch(() => undefined);
  });

  const stopWatching = useAuthStore.subscribe((next, previous) => {
    const ended = Boolean(previous.token) && !next.token;
    const otherUser = Boolean(previous.user && next.user && previous.user.id !== next.user.id);
    if (ended || otherUser) queryClient.clear();
  });

  return () => {
    stopListening();
    stopWatching();
  };
}
