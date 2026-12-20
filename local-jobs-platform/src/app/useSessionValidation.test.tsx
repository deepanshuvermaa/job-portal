import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useSessionValidation, SESSION_CHECK_INTERVAL_MS } from './useSessionValidation';
import { useAuthStore } from '../store/authStore';
import { loadCurrentUser } from '../services/auth';

vi.mock('../services/auth', () => ({ loadCurrentUser: vi.fn() }));

const USER = { id: 'u1', phone: '9999900001', role: 'worker' as const, name: 'Asha', verificationStatus: 'approved' as const, createdAt: '', updatedAt: '' };

afterEach(() => {
  vi.useRealTimers();
  useAuthStore.setState({ token: null, user: null, isAuthenticated: false });
});

describe('useSessionValidation', () => {
  it('loads the user on start and re-checks on focus at most every 5 minutes', async () => {
    vi.mocked(loadCurrentUser).mockResolvedValue(USER);
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    useAuthStore.setState({ token: 't', user: USER, isAuthenticated: true });

    renderHook(() => useSessionValidation());
    await waitFor(() => expect(loadCurrentUser).toHaveBeenCalledTimes(1));

    act(() => window.dispatchEvent(new Event('focus')));
    now += SESSION_CHECK_INTERVAL_MS - 1;
    act(() => window.dispatchEvent(new Event('focus')));
    expect(loadCurrentUser).toHaveBeenCalledTimes(1);

    now += 2;
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(loadCurrentUser).toHaveBeenCalledTimes(2));
  });

  it('logs out when the server rejects the session', async () => {
    vi.mocked(loadCurrentUser).mockImplementation(() => Promise.reject({ isAxiosError: true, response: { status: 401 } }));
    useAuthStore.setState({ token: 't', user: USER, isAuthenticated: true });
    renderHook(() => useSessionValidation());
    await waitFor(() => expect(useAuthStore.getState().token).toBeNull());
  });

  it('does nothing when signed out', () => {
    renderHook(() => useSessionValidation());
    act(() => window.dispatchEvent(new Event('focus')));
    expect(loadCurrentUser).not.toHaveBeenCalled();
  });
});
