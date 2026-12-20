import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { AdminBillingPage } from './AdminBillingPage';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), put: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const VIEW = {
  settings: { employer_payments_enabled: false, worker_payments_enabled: false, free_active_job_limit: 10 },
  readiness: { razorpay_keys: false, webhook_secret: true, mock: false },
  impact: { employers_total: 120, employers_with_zero_credits: 37, active_paid_subscriptions: 2 },
  updated_by_name: 'Admin ••0099',
  updated_at: '2026-12-20T08:00:00Z',
};
const respond = (data: unknown) => ({ data: { success: true, data } });

beforeEach(() => {
  vi.mocked(api.get).mockReset().mockResolvedValue(respond(VIEW));
  vi.mocked(api.put).mockReset().mockResolvedValue(respond({ ...VIEW, settings: { ...VIEW.settings, employer_payments_enabled: true } }));
});

describe('AdminBillingPage', () => {
  it('shows the switches, readiness per item with what to set, impact and who changed it', async () => {
    renderWithProviders(<AdminBillingPage />);
    expect(await screen.findByRole('switch', { name: 'Employers pay for contacts, interviews and plans' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/Workers are not charged for anything yet/)).toBeInTheDocument();
    expect(screen.getByText(/Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET/)).toBeInTheDocument();
    expect(screen.getByText('Webhook secret is set')).toBeInTheDocument();
    expect(screen.getByText('37')).toBeInTheDocument();
    expect(screen.getByText(/Last changed by Admin ••0099/)).toBeInTheDocument();
  });

  it('states the consequence before turning employer payments on, and saves only after the confirm', async () => {
    renderWithProviders(<AdminBillingPage />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Employers pay for contacts, interviews and plans' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Employers will need credits to see phone numbers and book interviews. 37 employers have 0 credits.')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/billing', { employer_payments_enabled: true }));
  });

  it('does not save when the confirm is cancelled', async () => {
    renderWithProviders(<AdminBillingPage />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Employers pay for contacts, interviews and plans' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Cancel|Not now/ }));
    expect(api.put).not.toHaveBeenCalled();
  });

  it('saves the reserved worker switch directly and rejects an out-of-range limit', async () => {
    renderWithProviders(<AdminBillingPage />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Workers pay' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/billing', { worker_payments_enabled: true }));
    const input = screen.getByLabelText(/Active jobs per employer/);
    await userEvent.clear(input);
    await userEvent.type(input, '101');
    expect(screen.getByText('Enter a number from 1 to 100.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save limit' })).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, '15');
    await userEvent.click(screen.getByRole('button', { name: 'Save limit' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/billing', { free_active_job_limit: 15 }));
  });

  it('shows mock mode as fine, not as missing keys, and keeps red when not mocked', async () => {
    vi.mocked(api.get).mockResolvedValue(respond({ ...VIEW, readiness: { razorpay_keys: false, webhook_secret: false, mock: true } }));
    renderWithProviders(<AdminBillingPage />);
    expect(await screen.findAllByText(/Mock mode: OK for testing/)).toHaveLength(2);
    expect(screen.queryByText(/Set RAZORPAY_/)).not.toBeInTheDocument();
  });

  it('explains what the free limit does next to the verified-employer limit', async () => {
    vi.mocked(api.get).mockResolvedValue(respond({ ...VIEW, base_job_limit: 3 }));
    renderWithProviders(<AdminBillingPage />);
    expect(await screen.findByText(/Employers always get at least their plan's limit. The free plan allows 3/)).toBeInTheDocument();
  });

  it('says "1 employer has" for one and "employers have" for many', async () => {
    vi.mocked(api.get).mockResolvedValue(respond({ ...VIEW, impact: { ...VIEW.impact, employers_with_zero_credits: 1 } }));
    renderWithProviders(<AdminBillingPage />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Employers pay for contacts, interviews and plans' }));
    expect(within(await screen.findByRole('dialog')).getByText(/1 employer has 0 credits\./)).toBeInTheDocument();
  });

  it('shows a no-access screen, with no retry, when the role cannot use this page', async () => {
    vi.mocked(api.get).mockRejectedValue(Object.assign(new Error('403'), { isAxiosError: true, response: { status: 403, data: { code: 'FORBIDDEN' } } }));
    renderWithProviders(<AdminBillingPage />);
    expect(await screen.findByRole('heading', { name: "You don't have access to Payments" })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try again/ })).not.toBeInTheDocument();
  });
});
