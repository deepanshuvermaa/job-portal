import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import { useMutation } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import React from 'react';
import { useAppStore } from '../../store/appStore';
import { loadDictionary } from '../../utils/translations';
import { apiErrorMessage, OfflineError } from './apiError';
import { createQueryClient } from './queryClient';

const OFFLINE_EN = "You're offline. Check your internet and try again.";

function mutate(failWith: unknown, options: Record<string, unknown> = {}) {
  const client = createQueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(
    () => useMutation({ mutationFn: () => Promise.reject(failWith), ...options }),
    { wrapper }
  );
  return hook;
}

beforeEach(async () => {
  await loadDictionary('en');
  useAppStore.setState({ language: 'en' });
});
afterEach(() => vi.restoreAllMocks());

describe('failed mutations', () => {
  it('toast the offline message when nothing else handles the error', async () => {
    const error = vi.spyOn(toast, 'error');
    const { result } = mutate(new OfflineError());
    result.current.mutate();
    await waitFor(() => expect(error).toHaveBeenCalledWith(OFFLINE_EN, { id: 'OFFLINE' }));
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('toast a plain network failure the same way', async () => {
    const error = vi.spyOn(toast, 'error');
    mutate(new AxiosError('Network Error', 'ERR_NETWORK')).result.current.mutate();
    await waitFor(() => expect(error).toHaveBeenCalledWith(OFFLINE_EN, { id: 'NETWORK' }));
  });

  it('add no second toast when the caller already showed the message', async () => {
    const error = vi.spyOn(toast, 'error');
    const failure = new OfflineError();
    const { result } = mutate(failure);
    result.current.mutate(undefined, { onError: (e) => toast.error(apiErrorMessage(e, (key) => key)) });
    await waitFor(() => expect(result.current.isError).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('stay silent when the mutation opts out', async () => {
    const error = vi.spyOn(toast, 'error');
    const { result } = mutate(new OfflineError(), { meta: { silent: true } });
    result.current.mutate();
    await waitFor(() => expect(result.current.isError).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(error).not.toHaveBeenCalled();
  });

  it('run while offline instead of waiting paused', async () => {
    const fn = vi.fn().mockResolvedValue('done');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { result } = mutate(null, { mutationFn: fn });
    result.current.mutate();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fn).toHaveBeenCalled();
  });
});
