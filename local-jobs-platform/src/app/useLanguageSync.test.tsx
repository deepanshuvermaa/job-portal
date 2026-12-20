import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const put = vi.hoisted(() => vi.fn(() => Promise.resolve({ data: {} })));
vi.mock('../services/api', () => ({ api: { put } }));

import { useAppStore } from '../store/appStore';
import { useAuthStore } from '../store/authStore';
import { useLanguageSync } from './useLanguageSync';

const signIn = (id: string) => useAuthStore.setState({ user: { id } as never, isAuthenticated: true });

beforeEach(() => {
  localStorage.clear();
  put.mockClear();
});
afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

describe('useLanguageSync', () => {
  it('sends nothing while signed out', () => {
    renderHook(() => useLanguageSync());
    expect(put).not.toHaveBeenCalled();
  });

  it('saves the app language once after sign-in, then only when it changes', async () => {
    useAppStore.setState({ language: 'hi' });
    signIn('u-1');
    const { rerender } = renderHook(() => useLanguageSync());
    await waitFor(() => expect(put).toHaveBeenCalledWith('/api/account/language', { language: 'hi' }));
    await waitFor(() => expect(localStorage.getItem('lj:language-synced:u-1')).toBe('hi'));

    rerender();
    expect(put).toHaveBeenCalledTimes(1);

    useAppStore.setState({ language: 'en' });
    rerender();
    await waitFor(() => expect(put).toHaveBeenLastCalledWith('/api/account/language', { language: 'en' }));
    expect(put).toHaveBeenCalledTimes(2);
  });

  it('tries again on the next load when a save failed', async () => {
    put.mockRejectedValueOnce(new Error('offline'));
    useAppStore.setState({ language: 'hi' });
    signIn('u-2');
    renderHook(() => useLanguageSync());
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem('lj:language-synced:u-2')).toBeNull();
  });
});
