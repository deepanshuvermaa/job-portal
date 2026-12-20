import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { api } from '../../../services/api';
import { CheckoutError, openCheckout } from '../checkout';
import { renderWithProviders } from '../../../test/render';
import { CreditPurchase } from './CreditPurchase';
import { SubscriptionPlans } from './SubscriptionPlans';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../checkout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../checkout')>()),
  openCheckout: vi.fn(),
}));

const PACKS = [
  { id: 'pack_5', credits: 5, price: 149, per_credit: 29.8 },
  { id: 'pack_15', credits: 15, price: 399, per_credit: 26.6 },
];

const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } });

function mockGets({ packsFail = false } = {}) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/api/billing/status') return ok({ employer_payments: true, worker_payments: false, free_active_job_limit: 10 });
    if (url === '/api/payments/packs') return packsFail ? Promise.reject(new Error('down')) : ok(PACKS);
    if (url === '/api/subscriptions/plans') return ok([{ id: 'starter', name: 'Starter', price: 499, credits_per_month: 20, max_active_jobs: 5, features: [] }]);
    if (url === '/api/subscriptions/my') return ok({ plan: 'free', status: 'active', is_free: true });
    if (url === '/api/payments/credits') return ok({ credits_remaining: 3, credits_used: 1, transactions: [] });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

describe('CreditPurchase', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset();
    vi.mocked(openCheckout).mockReset();
  });

  it('shows prices only from the packs endpoint', async () => {
    mockGets();
    renderWithProviders(<CreditPurchase />);
    expect(await screen.findByText('₹149')).toBeInTheDocument();
    expect(screen.getByText('₹399')).toBeInTheDocument();
    expect(screen.getByTestId('credit-balance')).toHaveTextContent('3 credits');
  });

  it('buys a pack by id through Razorpay and confirms the credits', async () => {
    mockGets();
    const success = vi.spyOn(toast, 'success');
    vi.mocked(api.post).mockImplementation((url: string) =>
      url === '/api/payments/create-order' ? ok({ orderId: 'order_1', key: 'rzp_test' }) : ok({ credits_added: 15 })
    );
    vi.mocked(openCheckout).mockResolvedValue({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });

    renderWithProviders(<CreditPurchase />);
    await userEvent.click(await screen.findByText('15 credits'));
    await userEvent.click(screen.getByRole('button', { name: /Pay ₹399/ }));

    await waitFor(() => expect(success).toHaveBeenCalledWith('15 credits added to your account.'));
    expect(api.post).toHaveBeenNthCalledWith(1, '/api/payments/create-order', { pack_id: 'pack_15' });
    expect(openCheckout).toHaveBeenCalledWith(expect.objectContaining({ key: 'rzp_test', orderId: 'order_1' }));
    expect(api.post).toHaveBeenNthCalledWith(2, '/api/payments/verify', {
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig',
    });
  });

  it('treats a closed payment window as a cancellation, not an error', async () => {
    mockGets();
    const neutral = vi.spyOn(toast, 'error');
    vi.mocked(api.post).mockImplementation(() => ok({ orderId: 'order_2', key: 'rzp_test' }));
    vi.mocked(openCheckout).mockRejectedValue(new CheckoutError('dismissed'));

    renderWithProviders(<CreditPurchase />);
    await userEvent.click(await screen.findByRole('button', { name: /Pay ₹149/ }));

    await waitFor(() => expect(openCheckout).toHaveBeenCalled());
    expect(neutral).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('shows an error with retry instead of a price list when packs cannot load', async () => {
    mockGets({ packsFail: true });
    renderWithProviders(<CreditPurchase />);
    expect(await screen.findByText("Couldn't load credit packs.")).toBeInTheDocument();
    expect(screen.queryByText('₹149')).not.toBeInTheDocument();
    mockGets();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('₹149')).toBeInTheDocument();
  });

  it('creates one order when Pay is tapped twice at once (E-02)', async () => {
    mockGets();
    let release: (value: unknown) => void = () => undefined;
    vi.mocked(api.post).mockImplementation(() => new Promise((resolve) => (release = resolve)));
    renderWithProviders(<CreditPurchase />);
    const pay = await screen.findByRole('button', { name: /Pay ₹149/ });
    // Both taps land before React re-renders, as on a fast double tap.
    await act(async () => {
      pay.click();
      pay.click();
    });
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: /Opening payment/ })).toBeDisabled();
    vi.mocked(openCheckout).mockRejectedValue(new CheckoutError('dismissed'));
    release({ data: { success: true, data: { orderId: 'order_3', key: 'rzp_test' } } });
  });

  it('locks every pay button while one purchase is running, and frees them afterwards', async () => {
    mockGets();
    let release: (value: unknown) => void = () => undefined;
    vi.mocked(api.post).mockImplementation(() => new Promise((resolve) => (release = resolve)));
    renderWithProviders(
      <>
        <CreditPurchase />
        <SubscriptionPlans />
      </>
    );
    await userEvent.click(await screen.findByRole('button', { name: /Pay ₹149/ }));
    const choosePlan = await screen.findByRole('button', { name: /Starter/ });
    await waitFor(() => expect(choosePlan).toBeDisabled());
    await userEvent.click(choosePlan);
    expect(api.post).toHaveBeenCalledTimes(1);

    vi.mocked(openCheckout).mockRejectedValue(new CheckoutError('dismissed'));
    release({ data: { success: true, data: { orderId: 'order_4', key: 'rzp_test' } } });
    await waitFor(() => expect(screen.getByRole('button', { name: /Pay ₹149/ })).toBeEnabled());
    expect(screen.getByRole('button', { name: /Starter/ })).toBeEnabled();
  });
});
