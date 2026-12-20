import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, type AxiosResponse } from 'axios';
import toast from 'react-hot-toast';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { renderWithProviders } from '../../test/render';
import type { SuggestedWorker } from './api';
import { SuggestedWorkers } from './components/SuggestedWorkers';

vi.mock('../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const worker = (extra: Partial<SuggestedWorker> = {}): SuggestedWorker => ({
  user_id: 'w-1', full_name: 'Ravi Kumar', city: 'Pune', skills: ['driving', 'licence', 'maps', 'night shift', 'welding'], experience_years: 3, photo_url: null,
  verification_status: 'approved', score: 91, tier: 'good', reasons: { skills: { matched: 3, near: 0, of: 4 }, distance_km: 2.4, pay: 'fits' },
  invited_at: null, unlocked: false, ...extra,
});

const page = (items: SuggestedWorker[], totalPages = 1) => Promise.resolve({ data: { success: true, data: items, pagination: { page: 1, limit: 10, total: items.length, totalPages } } });
const fail = (status: number, code: string) =>
  Promise.reject(new AxiosError('failed', String(status), undefined, undefined, { status, data: { success: false, code } } as AxiosResponse));

describe('SuggestedWorkers', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset();
  });

  it('shows the tier and the reasons for each worker, and never a phone number', async () => {
    vi.mocked(api.get).mockReturnValue(page([worker()]));
    renderWithProviders(<SuggestedWorkers jobId="job-1" />);
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('Good match')).toBeInTheDocument();
    expect(screen.getByText('3 of 4 skills · 2.4 km away · Pay fits')).toBeInTheDocument();
    expect(screen.getByText('Skills: driving, licence, maps, night shift')).toBeInTheDocument();
    expect(screen.getByText('Phone numbers stay hidden until you unlock them.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\d{10}/);
    expect(api.get).toHaveBeenCalledWith('/api/employers/jobs/job-1/suggested-workers', { params: { page: 1, limit: 10 } });
  });

  it('invites with one tap, confirms, and shows Invited once the list refreshes', async () => {
    const toastSuccess = vi.spyOn(toast, 'success').mockReturnValue('t');
    vi.mocked(api.get).mockReturnValueOnce(page([worker()])).mockReturnValue(page([worker({ invited_at: '2026-12-20T10:00:00Z' })]));
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: { invited: true, already: false } } });
    renderWithProviders(<SuggestedWorkers jobId="job-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Invite to apply' }));

    expect(api.post).toHaveBeenCalledWith('/api/employers/jobs/job-1/invites', { worker_id: 'w-1' });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Invite sent. They will get a message.'));
    const done = await screen.findByRole('button', { name: 'Invited' });
    expect(done).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Invite to apply' })).not.toBeInTheDocument();
    toastSuccess.mockRestore();
  });

  it('shows an already invited worker as Invited from the start', async () => {
    vi.mocked(api.get).mockReturnValue(page([worker({ invited_at: '2026-12-20T10:00:00Z' })]));
    renderWithProviders(<SuggestedWorkers jobId="job-1" />);
    expect(await screen.findByRole('button', { name: 'Invited' })).toBeDisabled();
  });

  it.each([
    [429, 'RATE_LIMITED', 'You can invite 20 workers a day. Try again tomorrow.'],
    [409, 'ALREADY_APPLIED', 'This worker has already applied.'],
    [409, 'JOB_NOT_OPEN', 'This job is not open, so you cannot invite anyone.'],
  ])('says what to do when the invite is refused (%s %s)', async (status, code, message) => {
    const toastError = vi.spyOn(toast, 'error').mockReturnValue('t');
    vi.mocked(api.get).mockReturnValue(page([worker()]));
    vi.mocked(api.post).mockImplementation(() => fail(status, code));
    renderWithProviders(<SuggestedWorkers jobId="job-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Invite to apply' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(message));
    expect(screen.getByRole('button', { name: 'Invite to apply' })).toBeEnabled();
    toastError.mockRestore();
  });

  it('gives a next step when nobody matches yet', async () => {
    vi.mocked(api.get).mockReturnValue(page([]));
    renderWithProviders(<SuggestedWorkers jobId="job-1" />);
    expect(await screen.findByText('No matching workers yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See my jobs' })).toHaveAttribute('href', '/employer/jobs');
  });

  it('loads the next page on request', async () => {
    vi.mocked(api.get).mockReturnValueOnce(page([worker()], 2)).mockReturnValue(page([worker({ user_id: 'w-2', full_name: 'Sita Devi', tier: 'close' })], 2));
    renderWithProviders(<SuggestedWorkers jobId="job-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Show more workers' }));
    expect(await screen.findByText('Sita Devi')).toBeInTheDocument();
    expect(screen.getByText('Close match')).toBeInTheDocument();
  });

  it('reads in Hindi', async () => {
    useAppStore.setState({ language: 'hi' });
    vi.mocked(api.get).mockReturnValue(page([worker()]));
    renderWithProviders(<SuggestedWorkers jobId="job-1" />);
    expect(await screen.findByText('आपके लिए सही')).toBeInTheDocument();
    expect(screen.getByText('4 में से 3 हुनर · 2.4 किमी दूर · सैलरी ठीक')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'अप्लाई के लिए बुलाएँ' })).toBeInTheDocument();
  });

  it('keeps every action at least 44 px tall', async () => {
    vi.mocked(api.get).mockReturnValue(page([worker()]));
    renderWithProviders(<SuggestedWorkers jobId="job-1" />);
    const invite = await screen.findByRole('button', { name: 'Invite to apply' });
    expect(invite.className).toMatch(/min-h-\[?(44|48|11|12)/);
  });
});
