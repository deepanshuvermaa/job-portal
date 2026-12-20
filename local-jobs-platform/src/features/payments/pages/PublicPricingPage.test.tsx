import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { PublicPricingPage } from './PublicPricingPage';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

function serve(employerPays: boolean) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    const routes: Record<string, unknown> = {
      '/api/billing/status': { employer_payments: employerPays, worker_payments: false, free_active_job_limit: 10 },
      '/api/payments/packs': [{ id: 'pack_5', credits: 5, price: 149, per_credit: 29.8 }, { id: 'pack_20', credits: 20, price: 499, per_credit: 24.95 }],
      '/api/subscriptions/plans': [{ id: 'free', name: 'Free', price: 0, credits_per_month: 2, max_active_jobs: 1, features: [] }, { id: 'starter', name: 'Starter', price: 499, credits_per_month: 20, max_active_jobs: 5, features: [] }],
    };
    if (!(url in routes)) return Promise.reject(new Error(`unexpected GET ${url}`));
    return Promise.resolve({ data: { success: true, data: routes[url] } });
  });
}

beforeEach(() => {
  vi.mocked(api.get).mockReset();
});

describe('PublicPricingPage', () => {
  it('lists packs and plans from the public endpoints with no purchase button, only a sign-up CTA', async () => {
    serve(true);
    renderWithProviders(<PublicPricingPage />, { route: '/pricing' });
    expect(await screen.findByText('Starter')).toBeInTheDocument();
    expect(await screen.findByText('5 credits')).toBeInTheDocument();
    expect(screen.queryByText('Free during launch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pay|buy|get/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Post a job' })).toHaveAttribute('href', '/auth/phone?intent=employer');
    expect(api.get).not.toHaveBeenCalledWith('/api/payments/credits');
  });

  it('shows the free-launch banner while employers do not pay', async () => {
    serve(false);
    renderWithProviders(<PublicPricingPage />, { route: '/pricing' });
    expect(await screen.findByText('Free during launch')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pay|get starter/i })).not.toBeInTheDocument();
  });

  it('does not contradict the free-launch job limit on the plan cards (QE-03)', async () => {
    serve(false);
    renderWithProviders(<PublicPricingPage />, { route: '/pricing' });
    expect(await screen.findByText('Post up to 10 active jobs')).toBeInTheDocument();
    expect((await screen.findAllByText('Up to 10 active jobs during launch')).length).toBe(2);
    expect(screen.queryByText(/Up to 1 active job/)).not.toBeInTheDocument();
  });

  it('writes "1 active job" in the singular when employers pay', async () => {
    serve(true);
    renderWithProviders(<PublicPricingPage />, { route: '/pricing' });
    expect(await screen.findByText('Up to 1 active job')).toBeInTheDocument();
  });
});
