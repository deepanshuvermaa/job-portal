import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { useAuthStore } from '../../../store/authStore';
import { renderWithProviders } from '../../../test/render';
import { ReconsentPrompt } from './ReconsentPrompt';
import { ReverificationNotice } from './ReverificationNotice';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const STALE = { current_version: '2026-12-draft', accepted_version: '2025-01', accepted_at: null, whatsapp_opt_in: false, needs_reconsent: true };

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ isAuthenticated: true, user: { id: 'w', role: 'worker', phone: '9', name: 'A', verificationStatus: 'approved', createdAt: '', updatedAt: '' } as never });
  vi.mocked(api.get).mockResolvedValue({ data: { data: STALE } });
  vi.mocked(api.post).mockResolvedValue({ data: { data: { ...STALE, needs_reconsent: false } } });
});

describe('ReconsentPrompt', () => {
  it('asks a user on an older version to accept, and saves the WhatsApp choice with it', async () => {
    renderWithProviders(<ReconsentPrompt />);
    expect(await screen.findByRole('dialog', { name: 'We updated our terms' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send me job updates on WhatsApp' }));
    await userEvent.click(screen.getByRole('button', { name: 'I agree, continue' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/account/consent', { terms_version: '2026-12-draft', whatsapp_opt_in: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('stays away from people who already accepted, and from the legal pages themselves', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: { ...STALE, needs_reconsent: false } } });
    renderWithProviders(<ReconsentPrompt />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not appear on the terms page, so the terms can be read', async () => {
    renderWithProviders(<ReconsentPrompt />, { route: '/terms' });
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('ReverificationNotice', () => {
  it('tells an employer that changed tax details are being checked again', () => {
    renderWithProviders(<ReverificationNotice needed />);
    expect(screen.getByRole('status')).toHaveTextContent('We are checking your business again');
  });

  it('shows nothing otherwise', () => {
    renderWithProviders(<ReverificationNotice />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
