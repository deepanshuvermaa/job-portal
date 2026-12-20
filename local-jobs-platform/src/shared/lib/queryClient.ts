import { MutationCache, QueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { OfflineError } from './apiError';
import { toastUnhandledMutationError } from './errorToast';

/**
 * Client errors will not succeed on retry, and an offline device cannot (reconnecting refetches instead); network
 * and 5xx errors get two more tries.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof OfflineError) return false;
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (status !== undefined && status >= 400 && status < 500) return false;
  return failureCount < 2;
}

export function createQueryClient() {
  return new QueryClient({
    mutationCache: new MutationCache({ onError: (error, _vars, _ctx, mutation) => toastUnhandledMutationError(error, mutation.meta) }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: shouldRetry,
        // Users pay per MB; refetch on navigation and explicit retry, not on every tab switch.
        refetchOnWindowFocus: false,
        // 'always': offline, a load fails at once with the offline state instead of waiting paused behind a
        // spinner (QW-02). TanStack turns reconnect refetching off for 'always' unless asked, so ask: the
        // failed load comes back by itself when the connection does.
        networkMode: 'always',
        refetchOnReconnect: true,
      },
      // 'always': offline, a press must fail at once with the offline message, not wait paused (E-13).
      mutations: { retry: false, networkMode: 'always' },
    },
  });
}
