import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { api } from '../../services/api';
import { renderWithProviders } from '../../test/render';
import { EmployerDashboard } from '../../pages/EmployerDashboard';
import { EmployerPricingPage } from '../../pages/EmployerPricingPage';
import { InterviewScheduler } from '../interviews/components/InterviewScheduler';
import { UnlockContact } from '../unlocks/components/UnlockContact';

vi.mock('../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const PLANS = [
  { id: 'free', name: 'Free', price: 0, credits_per_month: 2, max_active_jobs: 1, features: [] },
  { id: 'starter', name: 'Starter', price: 499, credits_per_month: 20, max_active_jobs: 5, features: [] },
  { id: 'growth', name: 'Growth', price: 1499, credits_per_month: 80, max_active_jobs: 20, features: [] },
];

/** employerPays decides what /api/billing/status answers; unknown URLs fail like an unreachable server. */
function serve(employerPays: boolean) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    const routes: Record<string, unknown> = {
      '/api/billing/status': { employer_payments: employerPays, worker_payments: false, free_active_job_limit: 10 },
      '/api/unlocks': { worker_ids: [] },
      '/api/payments/credits': { credits_remaining: 3, credits_used: 0, transactions: [] },
      '/api/payments/packs': [{ id: 'pack_5', credits: 5, price: 149, per_credit: 29.8 }],
      '/api/subscriptions/plans': PLANS,
      '/api/subscriptions/my': { plan: 'free', status: 'active', is_free: true },
      '/api/payments/ledger': [],
      '/api/payments/invoices': [],
    };
    if (!(url in routes)) return Promise.reject(new Error(`unexpected GET ${url}`));
    return Promise.resolve({ data: { success: true, data: routes[url], pagination: { total: 0 } } });
  });
}

beforeEach(() => {
  vi.mocked(api.get).mockReset();
  vi.mocked(api.post).mockReset();
});

describe('UnlockContact by payment mode', () => {
  it('says "Show number" with no credit talk and no balance while employers do not pay', async () => {
    serve(false);
    renderWithProviders(<UnlockContact workerId="w-1" />);
    expect(await screen.findByRole('button', { name: 'Show number' })).toBeInTheDocument();
    expect(await screen.findByText(/Free during launch/)).toBeInTheDocument();
    expect(screen.queryByText(/credit/i)).not.toBeInTheDocument();
  });

  it('keeps the one-credit button and balance when employers pay', async () => {
    serve(true);
    renderWithProviders(<UnlockContact workerId="w-1" />);
    expect(await screen.findByRole('button', { name: 'Unlock contact (1 credit)' })).toBeInTheDocument();
    expect(await screen.findByText('You have 3 credits')).toBeInTheDocument();
  });
});

describe('InterviewScheduler by payment mode', () => {
  const render = () => renderWithProviders(<InterviewScheduler open applicationId="a" workerName="Ramesh" jobTitle="Driver" onClose={() => undefined} />);

  it('shows Free and never the credit warning while employers do not pay', async () => {
    serve(false);
    render();
    expect(await screen.findByText('Free during launch. No credit is used.')).toBeInTheDocument();
    expect(screen.queryByText(/Uses 1 credit/)).not.toBeInTheDocument();
  });

  it('warns about the credit when employers pay', async () => {
    serve(true);
    render();
    expect(await screen.findByText("Uses 1 credit and unlocks this worker's contact.")).toBeInTheDocument();
  });
});

describe('EmployerPricingPage by payment mode', () => {
  it('replaces packs with the free-launch panel and shows plans as available later', async () => {
    serve(false);
    renderWithProviders(<EmployerPricingPage />);
    expect(await screen.findByRole('heading', { name: 'Free during launch' })).toBeInTheDocument();
    expect(screen.getByText('Post up to 10 active jobs')).toBeInTheDocument();
    const later = await screen.findAllByText('Available later');
    expect(later.length).toBe(PLANS.length);
    // Not faded with opacity: that took the card's gray text below AA 4.5:1 (axe color-contrast at 390 px).
    for (const note of later) expect(note.closest('li')?.className).not.toMatch(/opacity-/);
    expect(screen.queryByRole('button', { name: /Get Starter/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Buy credits')).not.toBeInTheDocument();
    expect(screen.queryByText('₹149')).not.toBeInTheDocument();
  });

  it('never states a lower job limit than the free-launch panel (QE-03)', async () => {
    serve(false);
    renderWithProviders(<EmployerPricingPage />);
    expect(await screen.findByText('Post up to 10 active jobs')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('Up to 10 active jobs during launch')).toHaveLength(2));
    expect(screen.getByText('Up to 20 active jobs')).toBeInTheDocument();
    expect(screen.queryByText(/Up to 1 active job/)).not.toBeInTheDocument();
  });

  it('says "1 active job" on the Free plan card when employers pay', async () => {
    serve(true);
    renderWithProviders(<EmployerPricingPage />);
    expect(await screen.findByText('Up to 1 active job')).toBeInTheDocument();
    expect(screen.queryByText(/1 active jobs/)).not.toBeInTheDocument();
  });

  it('sells packs and plans when employers pay', async () => {
    serve(true);
    renderWithProviders(<EmployerPricingPage />);
    expect(await screen.findByText('₹149')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /Get Starter/ })).toBeInTheDocument());
    expect(screen.queryByText('Free during launch')).not.toBeInTheDocument();
  });

  it('shows the paid page while the status has not arrived', async () => {
    vi.mocked(api.get).mockImplementation(() => new Promise(() => undefined));
    renderWithProviders(<EmployerPricingPage />);
    expect(screen.queryByText('Free during launch')).not.toBeInTheDocument();
  });
});

describe('EmployerDashboard by payment mode', () => {
  it('hides the credit balance and the buy link while employers do not pay', async () => {
    serve(false);
    renderWithProviders(<EmployerDashboard />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/billing/status'));
    await waitFor(() => expect(screen.queryByText('Interview credits')).not.toBeInTheDocument());
    expect(screen.getByText('Open jobs')).toBeInTheDocument();
  });

  it('shows the credit balance when employers pay', async () => {
    serve(true);
    renderWithProviders(<EmployerDashboard />);
    expect(await screen.findByText('Interview credits')).toBeInTheDocument();
  });
});
