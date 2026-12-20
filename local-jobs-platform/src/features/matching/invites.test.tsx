import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { renderWithProviders } from '../../test/render';
import type { Job } from '../jobs/api';
import { FeedJobCard } from '../worker/components/FeedJobCard';
import { InvitedBanner } from './components/InvitedBanner';
import { InvitedJobs } from './components/InvitedJobs';

vi.mock('../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } });
const job = (extra: Partial<Job> = {}): Job => ({
  id: 'job-1', title: 'Delivery Driver', city: 'Pune', salary_min: 15000, salary_max: 20000, salary_type: 'monthly', employment_type: 'full-time',
  employer: { business_name: 'Acme Logistics' }, ...extra,
});
const card = (j: Job) => renderWithProviders(<FeedJobCard job={j} saved={false} saving={false} onToggleSave={() => undefined} />);

beforeEach(() => {
  vi.mocked(api.get).mockReset();
  vi.mocked(api.post).mockReset();
});

describe('FeedJobCard with a match', () => {
  it('shows the tier and the reasons instead of a percentage', () => {
    card(job({ match_score: 88, match_tier: 'good', match_reasons: { skills: { matched: 3, near: 0, of: 4 }, distance_km: 2.4, pay: 'fits' } }));
    expect(screen.getByText('Good match')).toBeInTheDocument();
    expect(screen.getByText('3 of 4 skills · 2.4 km away · Pay fits')).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    expect(screen.queryByText(/invited you/)).not.toBeInTheDocument();
  });

  it('marks a close match as close', () => {
    card(job({ match_tier: 'close', match_reasons: { same_city: true } }));
    expect(screen.getByText('Close match')).toBeInTheDocument();
  });

  it('names the employer who invited the worker', () => {
    card(job({ match_tier: 'good', match_reasons: { pay: 'fits' }, invited_at: '2026-12-20T10:00:00Z' }));
    expect(screen.getByText('Acme Logistics invited you')).toBeInTheDocument();
  });

  it('shows the invite in Hindi', () => {
    useAppStore.setState({ language: 'hi' });
    card(job({ invited_at: '2026-12-20T10:00:00Z' }));
    expect(screen.getByText('Acme Logistics ने आपको बुलाया है')).toBeInTheDocument();
  });

  it('is a plain card for a job found by search, with no match', () => {
    card(job());
    expect(screen.queryByText(/match/i)).not.toBeInTheDocument();
  });
});

describe('InvitedBanner on the job page', () => {
  it('names the employer and applies with one tap', async () => {
    const toastSuccess = vi.spyOn(toast, 'success').mockReturnValue('t');
    vi.mocked(api.get).mockImplementation(() => ok({ applied: false, status: null }));
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: { id: 'app-1' } } });
    renderWithProviders(<InvitedBanner jobId="job-1" employerName="Acme Logistics" />);
    expect(screen.getByText('Acme Logistics invited you')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Apply now' }));
    expect(api.post).toHaveBeenCalledWith('/api/workers/jobs/job-1/apply', { cover_letter: null, expected_salary: null });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Application sent!'));
    await waitFor(() => expect(screen.queryByText('Acme Logistics invited you')).not.toBeInTheDocument());
    toastSuccess.mockRestore();
  });

  it('is gone for a worker who already applied', async () => {
    vi.mocked(api.get).mockImplementation(() => ok({ applied: true, status: 'pending' }));
    renderWithProviders(<InvitedBanner jobId="job-1" employerName="Acme Logistics" />);
    await waitFor(() => expect(screen.queryByText('Acme Logistics invited you')).not.toBeInTheDocument());
  });

  it('says what went wrong when applying fails', async () => {
    const toastError = vi.spyOn(toast, 'error').mockReturnValue('t');
    vi.mocked(api.get).mockImplementation(() => ok({ applied: false, status: null }));
    vi.mocked(api.post).mockRejectedValue(new Error('offline'));
    renderWithProviders(<InvitedBanner jobId="job-1" />);
    expect(screen.getByText('An employer invited you')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Apply now' }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    toastError.mockRestore();
  });
});

describe('InvitedJobs above the feed', () => {
  it('lists the invites with Apply one tap away', async () => {
    vi.mocked(api.get).mockImplementation(() => ok([job(), job({ id: 'job-2', title: 'Cook', employer: { business_name: 'Beta Foods' } })]));
    renderWithProviders(<InvitedJobs />);
    expect(await screen.findByText('Delivery Driver')).toBeInTheDocument();
    expect(screen.getByText('Beta Foods invited you')).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: 'Apply now' });
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/worker/jobs/job-1', '/worker/jobs/job-2']);
    expect(api.get).toHaveBeenCalledWith('/api/workers/invites');
  });

  it('takes no room when nobody invited the worker', async () => {
    vi.mocked(api.get).mockImplementation(() => ok([]));
    const { container } = renderWithProviders(<InvitedJobs />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
