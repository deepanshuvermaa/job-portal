import React from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useAppStore } from '../../../store/appStore';
import { useAuthStore } from '../../../store/authStore';
import type { Language, User } from '../../../types';
import { LocationProbe } from './LocationProbe';

interface Options {
  route?: string;
  /** Route pattern for `ui`; defaults to the pathname of `route`. */
  path?: string;
  lang?: Language;
}

/** Test harness only: the app's QueryClientProvider comes from S4 (CONTRACTS §6). */
export function renderAt(ui: React.ReactElement, { route = '/', path, lang = 'en' }: Options = {}) {
  useAppStore.setState({ language: lang });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pattern = path ?? route.split('?')[0];
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={pattern} element={ui} />
          <Route path="*" element={null} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

export function resetAuthStore(partial: Partial<ReturnType<typeof useAuthStore.getState>> = {}) {
  useAuthStore.setState({
    user: null,
    token: null,
    refreshToken: null,
    isAuthenticated: false,
    loading: false,
    suspended: false,
    ...partial,
  });
}

export function makeUser(role: User['role'], id = `u-${role}`): User {
  return {
    id,
    phone: '9876543210',
    role,
    name: '',
    verificationStatus: 'pending',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

/** axios-shaped backend error. */
export function backendError(status: number, code?: string) {
  return Object.assign(new Error(`HTTP ${status}`), {
    isAxiosError: true,
    response: { status, data: { success: false, error: 'server text must never be shown', code } },
  });
}

export function firebaseError(code: string) {
  return Object.assign(new Error(`Firebase: Error (${code}).`), { code });
}
