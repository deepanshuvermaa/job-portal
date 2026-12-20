import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, type AxiosResponse } from 'axios';
import { api } from '../../../services/api';
import { openCheckout } from '../../payments/checkout';
import { renderWithProviders } from '../../../test/render';
import { UnlockContact } from './UnlockContact';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../payments/checkout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../payments/checkout')>()),
  openCheckout: vi.fn(),
}));

const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } });
const fail = (status: number, code: string) =>
  Promise.reject(new AxiosError('failed', String(status), undefined, undefined, { status, data: { success: false, code } } as AxiosResponse));

interface World {
  balance: number;
  unlocked: string[];
}

/** A tiny fake server: unlocking spends one credit and remembers the worker. */
function serve(world: World) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/api/billing/status') return ok({ employer_payments: true, worker_payments: false, free_active_job_limit: 10 });
    if (url === '/api/unlocks') return ok({ worker_ids: world.unlocked });
    if (url === '/api/unlocks/w-1') return world.unlocked.includes('w-1') ? ok({ phone: '9000000001', whatsapp_url: 'https://wa.me/919000000001' }) : fail(403, 'FORBIDDEN');
    if (url === '/api/payments/credits') return ok({ credits_remaining: world.balance, credits_used: 0, transactions: [] });
    if (url === '/api/payments/packs') return ok([{ id: 'pack_5', credits: 5, price: 149, per_credit: 29.8 }]);
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  vi.mocked(api.post).mockImplementation((url: string) => {
    if (url === '/api/unlocks') {
      if (world.balance < 1) return fail(402, 'INSUFFICIENT_CREDITS');
      world.balance -= 1;
      world.unlocked.push('w-1');
      return ok({ unlock_id: 'u-1', already: false });
    }
    if (url === '/api/payments/create-order') return ok({ orderId: 'order_1', key: 'rzp_test' });
    if (url === '/api/payments/verify') {
      world.balance += 5;
      return ok({ credits_added: 5, plan: null });
    }
    return Promise.reject(new Error(`unexpected POST ${url}`));
  });
}

describe('UnlockContact', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset();
    vi.mocked(openCheckout).mockReset();
  });

  it('shows the cost and balance, then Call and WhatsApp after unlocking', async () => {
    serve({ balance: 3, unlocked: [] });
    renderWithProviders(<UnlockContact workerId="w-1" applicationId="app-1" />);
    expect(await screen.findByText('You have 3 credits')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Unlock contact (1 credit)' }));

    expect(await screen.findByRole('link', { name: /Call 9000000001/ })).toHaveAttribute('href', 'tel:9000000001');
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/919000000001');
    expect(api.post).toHaveBeenCalledWith('/api/unlocks', { worker_id: 'w-1', application_id: 'app-1' });
  });

  it('starts unlocked, without asking again, for a worker already unlocked', async () => {
    serve({ balance: 3, unlocked: ['w-1'] });
    renderWithProviders(<UnlockContact workerId="w-1" />);
    expect(await screen.findByRole('link', { name: /Call 9000000001/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Unlock contact/ })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('at zero credits opens the buy sheet, then unlocks right after the payment', async () => {
    serve({ balance: 0, unlocked: [] });
    vi.mocked(openCheckout).mockResolvedValue({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
    renderWithProviders(<UnlockContact workerId="w-1" />);

    await userEvent.click(await screen.findByRole('button', { name: 'Unlock contact (1 credit)' }));
    const sheet = await screen.findByRole('dialog', { name: 'Buy credits to continue' });
    expect(sheet).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalledWith('/api/unlocks', expect.anything());

    await userEvent.click(await screen.findByRole('button', { name: /Pay ₹149/ }));
    expect(await screen.findByRole('link', { name: /Call 9000000001/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledWith('/api/unlocks', { worker_id: 'w-1', application_id: null });
  });

  it('opens the sheet when the server says the balance ran out after the screen loaded', async () => {
    const world = { balance: 1, unlocked: [] as string[] };
    serve(world);
    renderWithProviders(<UnlockContact workerId="w-1" />);
    await screen.findByText('You have 1 credits');
    world.balance = 0;
    await userEvent.click(screen.getByRole('button', { name: 'Unlock contact (1 credit)' }));
    expect(await screen.findByRole('dialog', { name: 'Buy credits to continue' })).toBeInTheDocument();
  });

  it('uses a phone the screen already has when no unlock record exists', async () => {
    serve({ balance: 3, unlocked: [] });
    renderWithProviders(<UnlockContact workerId="w-1" knownPhone="9111111111" />);
    expect(await screen.findByRole('link', { name: /Call 9111111111/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'WhatsApp' })).not.toBeInTheDocument();
  });

  it('asks an unverified employer to get verified, with a link, when the server answers VERIFICATION_REQUIRED', async () => {
    serve({ balance: 3, unlocked: [] });
    vi.mocked(api.post).mockImplementation((url: string) => (url === '/api/unlocks' ? fail(403, 'VERIFICATION_REQUIRED') : Promise.reject(new Error(url))));
    renderWithProviders(<UnlockContact workerId="w-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Unlock contact (1 credit)' }));
    expect(await screen.findByText(/Get your business verified to see numbers of workers who have not applied/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Get verified' })).toHaveAttribute('href', '/employer/profile');
  });
});
