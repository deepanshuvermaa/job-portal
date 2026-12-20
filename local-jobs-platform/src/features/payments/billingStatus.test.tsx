import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { api } from '../../services/api';
import { createQueryClient } from '../../shared/lib/queryClient';
import { renderWithProviders } from '../../test/render';
import { InterviewScheduler } from '../interviews/components/InterviewScheduler';
import { UnlockContact } from '../unlocks/components/UnlockContact';
import { useBillingStatus } from './billingStatus';

vi.mock('../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

/** /api/billing/status never answers (still loading) or fails; everything else answers as in free mode. */
function serve(status: 'pending' | 'error') {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/api/billing/status') return status === 'pending' ? new Promise(() => undefined) : Promise.reject(new Error('down'));
    if (url === '/api/unlocks') return Promise.resolve({ data: { success: true, data: { worker_ids: [] } } });
    if (url === '/api/payments/credits') return Promise.resolve({ data: { success: true, data: { credits_remaining: 3, credits_used: 0, transactions: [] } } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

beforeEach(() => {
  vi.mocked(api.get).mockReset();
});

describe('useBillingStatus while the answer is unknown (m1)', () => {
  it('claims neither paid nor free while loading', () => {
    serve('pending');
    const client = createQueryClient();
    const { result } = renderHook(() => useBillingStatus(), {
      wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    expect(result.current).toMatchObject({ known: false, employerPays: false, employerFree: false });
  });

  it.each([[[]], [{}], [null], [{ employer_payments: 'no' }]])('treats a malformed answer %j as unknown, not as free', async (data) => {
    vi.mocked(api.get).mockResolvedValue({ data: { success: true, data } });
    const client = createQueryClient();
    const { result } = renderHook(() => useBillingStatus(), {
      wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.get).toHaveBeenCalledWith('/api/billing/status');
    expect(result.current).toMatchObject({ known: false, employerPays: false, employerFree: false });
  });

  it.each(['pending', 'error'] as const)('shows no credit cost, balance or "free" claim on Unlock while the status is %s', async (status) => {
    serve(status);
    renderWithProviders(<UnlockContact workerId="w-1" />);
    expect(await screen.findByRole('button', { name: /number|unlock/i })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(/credit/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Free during launch/i)).not.toBeInTheDocument();
  });

  it('shows no credit cost in the interview scheduler while loading', async () => {
    serve('pending');
    renderWithProviders(<InterviewScheduler open applicationId="a" workerName="Ramesh" jobTitle="Driver" onClose={() => undefined} />);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText(/credit/i)).not.toBeInTheDocument();
  });
});
