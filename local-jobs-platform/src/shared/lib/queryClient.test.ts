import { afterEach, describe, expect, it, vi } from 'vitest';
import { onlineManager, QueryObserver } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { OfflineError } from './apiError';
import { createQueryClient, shouldRetry } from './queryClient';

afterEach(() => onlineManager.setOnline(true));

describe('query defaults offline (QW-02)', () => {
  it('does not retry an offline failure, but still retries a dropped request', () => {
    expect(shouldRetry(0, new OfflineError())).toBe(false);
    expect(shouldRetry(0, new AxiosError('Network Error', 'ERR_NETWORK'))).toBe(true);
  });

  it('fails at once with the offline error instead of pausing, and loads again when back online', async () => {
    let online = false;
    onlineManager.setOnline(false);
    const queryFn = vi.fn(async () => {
      if (!online) throw new OfflineError();
      return 'jobs';
    });
    const client = createQueryClient();
    // QueryClientProvider mounts the client in the app; mounting is what listens for the connection coming back.
    client.mount();
    const observer = new QueryObserver(client, { queryKey: ['feed'], queryFn });
    const unsubscribe = observer.subscribe(() => undefined);

    await vi.waitFor(() => expect(observer.getCurrentResult().status).toBe('error'));
    expect(observer.getCurrentResult().fetchStatus).toBe('idle');
    expect(observer.getCurrentResult().error).toBeInstanceOf(OfflineError);
    expect(queryFn).toHaveBeenCalledTimes(1);

    online = true;
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe('jobs'));
    unsubscribe();
    client.unmount();
    client.clear();
  });
});
