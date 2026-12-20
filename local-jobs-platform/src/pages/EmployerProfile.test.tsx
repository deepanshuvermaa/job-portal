import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { renderWithProviders } from '../test/render';
import { EmployerProfile } from './EmployerProfile';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const PROFILE = { id: 'e1', business_name: 'Sharma Store', city: 'Agra', verification_status: 'approved' };

function setup() {
  vi.mocked(api.get).mockImplementation(() => Promise.resolve({ data: { success: true, data: PROFILE } }));
  const logout = vi.fn();
  useAuthStore.setState({ logout });
  renderWithProviders(<EmployerProfile />, { route: '/employer/profile' });
  return logout;
}

describe('EmployerProfile (Account)', () => {
  it('shows a rejection through the shared notice, with the reason and a way to send again', async () => {
    vi.mocked(api.get).mockImplementation(() => Promise.resolve({ data: { success: true, data: { ...PROFILE, verification_status: 'rejected', rejection_code: 'docs_unclear', rejection_reason: 'GST photo is blurry' } } }));
    renderWithProviders(<EmployerProfile />, { route: '/employer/profile' });
    expect(await screen.findByText(/GST photo is blurry/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Edit/i }).some((l) => l.getAttribute('href') === '/employer/profile/edit')).toBe(true);
    expect(screen.getByRole('button', { name: /send/i })).toBeInTheDocument();
  });

  it('shows verification status and links to plans, interviews and reports', async () => {
    setup();
    expect(await screen.findByText('Sharma Store')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Credits and plans/ })).toHaveAttribute('href', '/employer/pricing');
    expect(screen.getByRole('link', { name: /Interviews/ })).toHaveAttribute('href', '/employer/interviews');
    expect(screen.getByRole('link', { name: /My reports/ })).toHaveAttribute('href', '/reports');
  });

  it('logs out only after confirmation', async () => {
    const logout = setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    const dialog = screen.getByRole('dialog', { name: 'Log out of LocalJobs?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(logout).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  });
});
