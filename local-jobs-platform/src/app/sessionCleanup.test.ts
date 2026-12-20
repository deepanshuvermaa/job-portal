import axios, { AxiosError, AxiosHeaders, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { installSessionCleanup } from './sessionCleanup';

const disablePush = vi.fn<(authToken?: string) => Promise<'off'>>(async () => 'off');
vi.mock('../features/notifications/pushRegistration', () => ({ disablePush: (authToken?: string) => disablePush(authToken) }));

const USER = { id: 'u-1', phone: '9876543210', role: 'employer' as const, name: 'Asha', verificationStatus: 'approved' as const, createdAt: '', updatedAt: '' };

type Seen = { method?: string; url?: string; auth?: string };
let seen: Seen[] = [];
let respond: (config: InternalAxiosRequestConfig) => Promise<{ status: number; data: unknown }>;

const fail = (config: InternalAxiosRequestConfig, status: number, code?: string) =>
  Promise.reject(new AxiosError(String(status), 'ERR', config, undefined, { status, statusText: '', headers: {}, config, data: { success: false, code } }));

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

let queryClient: QueryClient;
let uninstall: () => void;
const originalAdapter = api.defaults.adapter;

beforeEach(() => {
  seen = [];
  disablePush.mockClear();
  respond = async () => ({ status: 204, data: '' });
  api.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
    seen.push({ method: config.method, url: config.url, auth: AxiosHeaders.from(config.headers).get('Authorization') as string | undefined });
    const { status, data } = await respond(config);
    return { status, statusText: '', headers: {}, config, data };
  }) as AxiosAdapter;
  queryClient = new QueryClient();
  uninstall = installSessionCleanup(queryClient);
  useAuthStore.getState().login(USER, 'access-1', 'refresh-1');
  queryClient.setQueryData(['applications', 'mine'], [{ id: 'a-1', worker_phone: '9000000001' }]);
});

afterEach(() => {
  uninstall();
  useAuthStore.getState().logout();
  api.defaults.adapter = originalAdapter;
  vi.restoreAllMocks();
});

describe('signing out (#1, #2, L1 logout)', () => {
  it('drops every cached query, removes the push token and ends the server session with the outgoing token', async () => {
    useAuthStore.getState().logout();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    await flush();
    expect(disablePush).toHaveBeenCalledWith('access-1');
    expect(seen).toContainEqual({ method: 'post', url: '/api/auth/logout', auth: 'Bearer access-1' });
  });

  it('does nothing extra when no session was open', async () => {
    useAuthStore.getState().logout();
    await flush();
    disablePush.mockClear();
    seen = [];
    useAuthStore.getState().logout();
    await flush();
    expect(disablePush).not.toHaveBeenCalled();
    expect(seen).toEqual([]);
  });

  it('drops the previous user’s data when someone else signs in on the same device', () => {
    useAuthStore.getState().login({ ...USER, id: 'u-2' }, 'access-2', 'refresh-2');
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('never refreshes just to log out: an expired token’s 401 is ignored', async () => {
    respond = async (config) => (config.url === '/api/auth/logout' ? fail(config, 401, 'UNAUTHORIZED') : { status: 204, data: '' });
    const refresh = vi.spyOn(axios, 'post');
    useAuthStore.getState().logout();
    await flush();
    expect(refresh).not.toHaveBeenCalled();
    expect(useAuthStore.getState().token).toBeNull();
  });
});

describe('a refresh the server rejects (session ended elsewhere)', () => {
  it('signs out and runs the same cleanup', async () => {
    respond = async (config) => (config.url === '/api/employers/jobs' ? fail(config, 401) : { status: 204, data: '' });
    vi.spyOn(axios, 'post').mockImplementation(async (url: string) => {
      const config = { headers: new AxiosHeaders(), url } as InternalAxiosRequestConfig;
      throw new AxiosError('401', 'ERR', config, undefined, { status: 401, statusText: '', headers: {}, config, data: { success: false, code: 'UNAUTHORIZED', error: 'Your session has ended. Please log in again.' } });
    });
    await expect(api.get('/api/employers/jobs')).rejects.toBeTruthy();
    await flush();
    expect(useAuthStore.getState().token).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(disablePush).toHaveBeenCalledWith('access-1');
  });
});
