import axios, { isAxiosError, type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/authStore';
import { OfflineError } from '../shared/lib/apiError';

// The API is served from the same origin as the app (one service), so production builds call relative
// /api/... paths. VITE_API_URL is optional: set it only to point a build at an API on another origin.
// The localhost fallback applies only to `vite dev`.
const API_BASE_URL = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:5000' : '')).replace(/\/$/, '');

export const API_BASE = API_BASE_URL;

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  // Fail at once instead of leaving a button spinning on a request that cannot finish (E-13).
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.reject(new OfflineError());
  const token = useAuthStore.getState().token;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

const REFRESH_PATH = '/api/firebase-auth/refresh-token';

/** Clears the session and sends the user to login, keeping where they were (CONTRACTS §5, §6 A8). Admin pages go to the admin login (A-17). */
function endSession(suspended: boolean) {
  useAuthStore.getState().logout();
  const base = import.meta.env.BASE_URL || '/';
  const here = window.location.pathname.startsWith(base) ? `/${window.location.pathname.slice(base.length)}` : '/';
  if (here === '/' || here.startsWith('/auth') || here.startsWith('/admin/login')) return;
  const login = here.startsWith('/admin') && !suspended ? 'admin/login' : 'auth/phone';
  const query = suspended ? 'reason=suspended' : `next=${encodeURIComponent(here + window.location.search)}`;
  window.location.assign(`${base}${login}?${query}`);
}

/** A refresh rejected by the server ends the session; a network failure keeps it for the next try. */
async function refreshAccessToken(): Promise<string | null> {
  const { refreshToken, setToken } = useAuthStore.getState();
  if (!refreshToken) {
    endSession(false);
    return null;
  }
  try {
    const { data } = await axios.post(`${API_BASE_URL}${REFRESH_PATH}`, { refreshToken });
    const { accessToken, refreshToken: rotated } = data.data as { accessToken: string; refreshToken?: string };
    setToken(accessToken, rotated ?? refreshToken);
    return accessToken;
  } catch (error) {
    const status = isAxiosError(error) ? error.response?.status : undefined;
    if (status === 401 || status === 403) {
      const code = isAxiosError(error) ? (error.response?.data as { code?: string } | undefined)?.code : undefined;
      endSession(code === 'ACCOUNT_SUSPENDED');
    }
    return null;
  }
}

/** Every 401 that arrives while a refresh is running waits for that same refresh. */
let inflightRefresh: Promise<string | null> | null = null;

function refreshOnce(): Promise<string | null> {
  inflightRefresh ??= refreshAccessToken().finally(() => {
    inflightRefresh = null;
  });
  return inflightRefresh;
}

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetriableConfig | undefined;
    // A ban while a session is open: every screen would otherwise show its own retry loop (W-09).
    const code = (error.response?.data as { code?: string } | undefined)?.code;
    if (error.response?.status === 403 && code === 'ACCOUNT_SUSPENDED' && useAuthStore.getState().token) {
      useAuthStore.getState().setSuspended(true);
    }
    if (error.response?.status !== 401 || !original || original._retry || !useAuthStore.getState().token) {
      return Promise.reject(error);
    }
    original._retry = true;
    const token = await refreshOnce();
    if (!token) return Promise.reject(error);
    original.headers.Authorization = `Bearer ${token}`;
    return api(original);
  }
);
