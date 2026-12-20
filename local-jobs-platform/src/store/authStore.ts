import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AuthState, User } from '../types';

/**
 * Session store. CONTRACTS §5: the persist key 'auth-storage' and its `state.token` /
 * `state.refreshToken` layout are stable; services/api.ts reads and writes tokens only
 * through `useAuthStore.getState()`. This module must never import services/api.ts.
 *
 * The signup hand-off (pending phone, intent, consent) lives in
 * features/auth/session.ts (sessionStorage), never here, and no Firebase token is kept.
 */
/** The session that is ending, handed to sign-out listeners before it is cleared. */
export interface EndingSession {
  token: string | null;
  refreshToken: string | null;
}

type SignOutListener = (session: EndingSession) => void;
const signOutListeners = new Set<SignOutListener>();

/**
 * Runs `listener` at the start of every logout that ends a session, with the outgoing tokens, before the store
 * forgets them. Every way out (the Log out buttons, a ban, a rejected refresh) goes through `logout()`, so this
 * is the one place for clean-up that needs the old session (removing the push token, ending it on the server).
 * Listeners must not block or throw: the local logout always completes.
 */
export function onSignOut(listener: SignOutListener): () => void {
  signOutListeners.add(listener);
  return () => signOutListeners.delete(listener);
}

interface AuthStore extends AuthState {
  refreshToken: string | null;
  /** The server said this account is banned while a session was open (CONTRACTS A8). Runtime only. */
  suspended: boolean;
  setSuspended: (suspended: boolean) => void;
  setUser: (user: User | null) => void;
  setToken: (token: string | null, refreshToken?: string | null) => void;
  login: (user: User, token: string, refreshToken?: string | null) => void;
  logout: () => void;
  setLoading: (loading: boolean) => void;
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      loading: false,
      suspended: false,

      setSuspended: (suspended) => set({ suspended }),

      setUser: (user) =>
        set({
          user,
          isAuthenticated: !!user,
        }),

      setToken: (token, refreshToken) =>
        set({
          token,
          refreshToken: refreshToken ?? null,
        }),

      login: (user, token, refreshToken) =>
        set({
          user,
          token,
          refreshToken: refreshToken ?? null,
          isAuthenticated: true,
          loading: false,
        }),

      logout: () => {
        const { token, refreshToken } = get();
        if (token || refreshToken) {
          signOutListeners.forEach((listener) => {
            try {
              listener({ token, refreshToken });
            } catch {
              // Clean-up is best effort; signing out must never fail because of it.
            }
          });
        }
        set({
          user: null,
          token: null,
          refreshToken: null,
          isAuthenticated: false,
          loading: false,
          suspended: false,
        });
      },

      setLoading: (loading) =>
        set({
          loading,
        }),
    }),
    {
      name: 'auth-storage',
      // Persist only the session. `loading` is runtime state; legacy keys (the old
      // pending-signup phone and Firebase token) are dropped from storage on the next write.
      partialize: (state) => ({
        user: state.user,
        token: state.token,
        refreshToken: state.refreshToken,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);
