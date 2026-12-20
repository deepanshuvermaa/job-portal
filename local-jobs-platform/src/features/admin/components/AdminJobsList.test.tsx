import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { AdminJobsList } from './AdminJobsList';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), put: vi.fn() } }));

const ME = { role: 'moderator', permissions: ['jobs.moderate'] };

const JOBS = [
  { id: 'j1', title: 'Cook', status: 'draft', created_at: '2026-12-18T10:00:00Z', city: 'Indore' },
  { id: 'j2', title: 'Guard', status: 'cancelled', created_at: '2026-12-10T10:00:00Z', city: 'Bhopal', rejection_reason: 'asks_for_money' },
  { id: 'j3', title: 'Rider', status: 'open', created_at: '2026-12-11T10:00:00Z', city: 'Indore' },
];

function setup() {
  vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: { success: true, data: url === '/api/admin/me' ? ME : JOBS } }));
  vi.mocked(api.put).mockResolvedValue({ data: { success: true, data: {} } });
  renderWithProviders(<AdminJobsList />);
}

describe('AdminJobsList', () => {
  it('shows a stored "cancelled" job with the canonical label and filters on cancelled', async () => {
    setup();
    expect(await screen.findByText('Guard')).toBeInTheDocument();
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    const option = screen.getByRole('option', { name: 'Rejected / cancelled' }) as HTMLOptionElement;
    expect(option.value).toBe('cancelled');
  });

  it('shows why a rejected job was rejected', async () => {
    setup();
    expect(await screen.findByText('Rejected: It asks candidates for money')).toBeInTheDocument();
  });

  it('shows the hold reasons of a waiting job with a Held marker', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => ({
      data: { success: true, data: url === '/api/admin/me' ? ME : [{ ...JOBS[0], moderation_reasons: ['risky_phrase'], moderation_phrases: ['registration fee'] }] },
    }));
    vi.mocked(api.put).mockResolvedValue({ data: { success: true, data: {} } });
    renderWithProviders(<AdminJobsList />);
    expect(await screen.findByText('Held')).toBeInTheDocument();
    expect(screen.getByText('Matched: registration fee')).toBeInTheDocument();
  });

  it('will not reject without a reason, then sends the reason code', async () => {
    setup();
    await screen.findByText('Cook');
    await userEvent.click(screen.getAllByRole('button', { name: 'Reject' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Why are you rejecting?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject 1' }));
    expect(within(dialog).getByText('Choose a reason or write one.')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'It asks candidates for money' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject 1' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/jobs/j1/reject', { reason_code: 'asks_for_money' }));
  });

  it('offers a live job a take-down, and approve only on a waiting one', async () => {
    setup();
    await screen.findByText('Rider');
    expect(screen.getByRole('button', { name: 'Take down' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1);
  });

  it('hides the decisions from a role that cannot moderate jobs', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: { success: true, data: url === '/api/admin/me' ? { role: 'support', permissions: [] } : JOBS } }));
    renderWithProviders(<AdminJobsList />);
    await screen.findByText('Rider');
    expect(screen.queryByRole('button', { name: 'Take down' })).not.toBeInTheDocument();
  });
});
