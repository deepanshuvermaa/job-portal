import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { WorkerApplications } from '../../../pages/WorkerApplications';
import { mockWorkerApi } from './fixtures';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const application = (id: string, status: string, title: string) => ({
  id,
  job_id: `job-${id}`,
  status,
  created_at: new Date().toISOString(),
  jobs: { id: `job-${id}`, title, city: 'Indore', salary_min: 10000, salary_max: 12000, employer_name: 'Quick Mart' },
});

describe('WorkerApplications', () => {
  it('labels every status with the shared status badge words', async () => {
    mockWorkerApi({
      applications: [application('a1', 'shortlisted', 'Cook'), application('a2', 'rejected', 'Driver'), application('a3', 'pending', 'Helper')],
    });
    renderWithProviders(<WorkerApplications />, { route: '/worker/applications' });

    expect(await screen.findByRole('link', { name: 'Cook' })).toBeInTheDocument();
    expect(screen.getAllByText('Shortlisted').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not selected').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Under review').length).toBeGreaterThan(0);
    // Only open applications can be withdrawn.
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(2);
  });

  it('withdraws only after the worker confirms', async () => {
    mockWorkerApi({ applications: [application('app-1', 'pending', 'Cook')] });
    vi.mocked(api.delete).mockResolvedValue({ data: { success: true, data: null } });
    renderWithProviders(<WorkerApplications />, { route: '/worker/applications' });

    await userEvent.click(await screen.findByRole('button', { name: 'Withdraw' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Withdraw your application for Cook?')).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalledWith('/api/workers/applications/app-1');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/workers/applications/app-1'));
  });

  it('keeps the application when the worker cancels', async () => {
    mockWorkerApi({ applications: [application('app-2', 'shortlisted', 'Driver')] });
    renderWithProviders(<WorkerApplications />, { route: '/worker/applications' });

    await userEvent.click(await screen.findByRole('button', { name: 'Withdraw' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /cancel|keep/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.delete).not.toHaveBeenCalledWith('/api/workers/applications/app-2');
  });

  it('shows why a system-closed application ended, not a bare "Not selected"', async () => {
    mockWorkerApi({
      applications: [
        { ...application('a1', 'rejected', 'Cook'), closed_reason: 'job_filled' },
        { ...application('a2', 'rejected', 'Driver'), closed_reason: 'job_removed' },
      ],
    });
    renderWithProviders(<WorkerApplications />, { route: '/worker/applications' });
    expect(await screen.findByText('Job filled. Keep applying, new jobs come in every day.')).toBeInTheDocument();
    expect(screen.getByText('Job no longer available.')).toBeInTheDocument();
    expect(screen.queryByText('Not selected')).not.toBeInTheDocument();
  });

  it('says the employer closed the job, without a Withdraw button (QW-03)', async () => {
    mockWorkerApi({ applications: [{ ...application('a1', 'rejected', 'Cook'), closed_reason: 'job_closed' }] });
    renderWithProviders(<WorkerApplications />, { route: '/worker/applications' });
    expect(await screen.findByText('The employer closed this job. Keep applying, new jobs come in every day.')).toBeInTheDocument();
    expect(screen.getByText('Closed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
  });

  it('does not offer Withdraw for a hired application (E-05)', async () => {
    mockWorkerApi({ applications: [application('a1', 'hired', 'Cook')] });
    renderWithProviders(<WorkerApplications />, { route: '/worker/applications' });
    expect(await screen.findByRole('link', { name: 'Cook' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
  });

  it('loads older applications with "Show more" (#11)', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string, config?: { params?: { page?: number } }) => {
      if (url !== '/api/workers/applications') return { data: { success: true, data: [] } };
      const page = config?.params?.page ?? 1;
      const data = page === 1 ? [application('a1', 'pending', 'Cook')] : [application('a2', 'pending', 'Driver')];
      return { data: { success: true, data, pagination: { page, limit: 1, total: 2, totalPages: 2 } } };
    });
    renderWithProviders(<WorkerApplications />, { route: '/worker/applications' });

    expect(await screen.findByRole('link', { name: 'Cook' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Driver' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByRole('link', { name: 'Driver' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/workers/applications', { params: { page: 2, limit: 20 } });
  });
});
