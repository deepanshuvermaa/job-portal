import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { api } from './api';
import { useAuthStore } from '../store/authStore';
import { OfflineError } from '../shared/lib/apiError';

type Reply = { status: number; data: unknown };

function respond(config: InternalAxiosRequestConfig, { status, data }: Reply) {
  const response = { data, status, statusText: '', headers: {}, config };
  if (status >= 400) return Promise.reject(new AxiosError(`HTTP ${status}`, 'ERR_BAD_RESPONSE', config, null, response));
  return Promise.resolve(response);
}

/** Routes both the api instance and the bare axios used for refresh through one fake server. */
function fakeServer(refreshReply: () => Promise<Reply> | Reply) {
  const calls = { refresh: 0 };
  const adapter: AxiosAdapter = async (config) => {
    if (config.url?.endsWith('/api/firebase-auth/refresh-token')) {
      calls.refresh += 1;
      return respond(config, await refreshReply());
    }
    const authorised = config.headers.Authorization === 'Bearer fresh';
    return respond(config, authorised ? { status: 200, data: { success: true, data: 'ok' } } : { status: 401, data: { success: false, code: 'UNAUTHORIZED' } });
  };
  api.defaults.adapter = adapter;
  axios.defaults.adapter = adapter;
  return calls;
}

const assign = vi.fn();

beforeEach(() => {
  localStorage.clear();
  useAuthStore.setState({ token: 'stale', refreshToken: 'refresh-1', user: null, isAuthenticated: true, suspended: false });
  vi.stubGlobal('location', { ...window.location, pathname: '/worker/jobs', search: '?city=Indore', assign });
  assign.mockClear();
});

afterEach(() => vi.unstubAllGlobals());

describe('api refresh interceptor', () => {
  it('refreshes once for concurrent 401s and retries every request', async () => {
    const calls = fakeServer(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return { status: 200, data: { success: true, data: { accessToken: 'fresh', refreshToken: 'refresh-2' } } };
    });

    const results = await Promise.all([api.get('/api/a'), api.get('/api/b'), api.get('/api/c')]);

    expect(results.map((r) => r.data.data)).toEqual(['ok', 'ok', 'ok']);
    expect(calls.refresh).toBe(1);
    expect(useAuthStore.getState().token).toBe('fresh');
    expect(useAuthStore.getState().refreshToken).toBe('refresh-2');
  });

  it('keeps the refreshed token when the store is written again (A9)', async () => {
    fakeServer(() => ({ status: 200, data: { success: true, data: { accessToken: 'fresh', refreshToken: 'refresh-2' } } }));
    await api.get('/api/a');

    useAuthStore.getState().setUser({
      id: 'u1',
      phone: '9999900001',
      role: 'worker',
      name: 'Asha',
      verificationStatus: 'approved',
      createdAt: '',
      updatedAt: '',
    });

    const persisted = JSON.parse(localStorage.getItem('auth-storage') ?? '{}');
    expect(persisted.state.token).toBe('fresh');
    expect(persisted.state.refreshToken).toBe('refresh-2');
  });

  it('logs a suspended user out and says why (A8)', async () => {
    fakeServer(() => ({ status: 401, data: { success: false, code: 'ACCOUNT_SUSPENDED' } }));
    await expect(api.get('/api/a')).rejects.toBeInstanceOf(AxiosError);
    expect(useAuthStore.getState().token).toBeNull();
    expect(assign).toHaveBeenCalledWith('/auth/phone?reason=suspended');
  });

  it('sends an expired session back to login with the page it was on', async () => {
    fakeServer(() => ({ status: 401, data: { success: false, code: 'UNAUTHORIZED' } }));
    await expect(api.get('/api/a')).rejects.toBeInstanceOf(AxiosError);
    expect(useAuthStore.getState().token).toBeNull();
    expect(assign).toHaveBeenCalledWith(`/auth/phone?next=${encodeURIComponent('/worker/jobs?city=Indore')}`);
  });

  it('keeps the session when the refresh fails for network reasons', async () => {
    fakeServer(() => Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK')));
    await expect(api.get('/api/a')).rejects.toBeInstanceOf(AxiosError);
    expect(useAuthStore.getState().token).toBe('stale');
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('offline and admin sessions', () => {
  it('fails at once with a typed offline error and sends nothing while the device is offline (E-13)', async () => {
    const adapter = vi.fn();
    api.defaults.adapter = adapter;
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(api.post('/api/employers/jobs', {})).rejects.toBeInstanceOf(OfflineError);
    expect(adapter).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('sends an expired admin session to the admin login, keeping the page (A-17)', async () => {
    vi.stubGlobal('location', { ...window.location, pathname: '/admin/queues', search: '', assign });
    fakeServer(() => ({ status: 401, data: { success: false, code: 'UNAUTHORIZED' } }));
    await expect(api.get('/api/a')).rejects.toBeInstanceOf(AxiosError);
    expect(assign).toHaveBeenCalledWith(`/admin/login?next=${encodeURIComponent('/admin/queues')}`);
  });
});

describe('a ban during an open session (W-09)', () => {
  const banned = () => api.defaults.adapter = (async (config: InternalAxiosRequestConfig) => respond(config, { status: 403, data: { success: false, code: 'ACCOUNT_SUSPENDED' } })) as AxiosAdapter;

  it('raises the suspended flag instead of leaving each screen to retry', async () => {
    banned();
    await expect(api.get('/api/auth/me')).rejects.toBeInstanceOf(AxiosError);
    expect(useAuthStore.getState().suspended).toBe(true);
    expect(useAuthStore.getState().token).toBe('stale');
  });

  it('ignores the same answer at sign-in, where no session is open', async () => {
    useAuthStore.setState({ token: null });
    banned();
    await expect(api.post('/api/firebase-auth/verify', {})).rejects.toBeInstanceOf(AxiosError);
    expect(useAuthStore.getState().suspended).toBe(false);
  });

  it('is cleared by logging out', () => {
    useAuthStore.setState({ suspended: true });
    useAuthStore.getState().logout();
    expect(useAuthStore.getState().suspended).toBe(false);
  });
});
