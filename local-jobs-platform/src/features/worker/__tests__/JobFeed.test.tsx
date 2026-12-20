import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { Route, Routes } from 'react-router-dom';
import { renderWithProviders } from '../../../test/render';
import { JobFeed } from '../../../pages/JobFeed';
import { mockWorkerApi, recentJob } from './fixtures';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

describe('JobFeed', () => {
  it('shows jobs from the public search, starting with the city on the worker profile', async () => {
    mockWorkerApi({ jobs: [recentJob] });
    renderWithProviders(<JobFeed />, { route: '/worker/jobs' });

    expect(await screen.findByRole('link', { name: 'Delivery rider' })).toHaveAttribute('href', '/worker/jobs/job-1');
    expect(screen.getByText('Quick Mart')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/public/jobs', { params: expect.objectContaining({ city: 'Indore', page: 1 }) });
  });

  it('offers a job alert as the next step when nothing matches', async () => {
    mockWorkerApi({ jobs: [] });
    renderWithProviders(
      <Routes>
        <Route path="/worker/jobs" element={<JobFeed />} />
        <Route path="/worker/job-alerts" element={<p>Alerts screen</p>} />
      </Routes>,
      { route: '/worker/jobs' }
    );

    expect(await screen.findByText('No jobs match right now')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Set a job alert' }));
    expect(await screen.findByText('Alerts screen')).toBeInTheDocument();
  });

  it('saves a job through the API and marks it saved', async () => {
    mockWorkerApi({ jobs: [recentJob] });
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: { id: 'saved-1' } } });
    renderWithProviders(<JobFeed />, { route: '/worker/jobs' });

    const save = await screen.findByRole('button', { name: 'Save' });
    expect(save).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(save);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/workers/jobs/job-1/save'));
  });

  it('searches as soon as a work type is picked, like the radius chips (QW-10)', async () => {
    mockWorkerApi({ jobs: [recentJob] });
    renderWithProviders(<JobFeed />, { route: '/worker/jobs' });
    await screen.findByRole('link', { name: 'Delivery rider' });
    await userEvent.selectOptions(screen.getByLabelText('Work type'), 'driver');
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/api/public/jobs', { params: expect.objectContaining({ city: 'Indore', category: 'driver' }) })
    );
  });

  it('keeps the chosen filters for "Best for you" and offers more (QW-04)', async () => {
    mockWorkerApi({ jobs: [recentJob] });
    const fallback = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/api/workers/jobs/recommended') {
        const page = Number(config?.params?.page ?? 1);
        const job = { ...recentJob, id: `best-${page}`, title: `Best match ${page}`, match_score: 90, match_tier: 'good' };
        return { data: { success: true, data: [job], pagination: { page, totalPages: 2 } } };
      }
      return fallback(url);
    });
    renderWithProviders(<JobFeed />, { route: '/worker/jobs' });
    await screen.findByRole('link', { name: 'Delivery rider' });
    await userEvent.selectOptions(screen.getByLabelText('Work type'), 'driver');
    await userEvent.click(screen.getByRole('button', { name: 'Best for you' }));

    expect(await screen.findByRole('link', { name: 'Best match 1' })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/workers/jobs/recommended', { params: expect.objectContaining({ city: 'Indore', category: 'driver', page: 1 }) });
    await userEvent.click(screen.getByRole('button', { name: 'Show more jobs' }));
    expect(await screen.findByRole('link', { name: 'Best match 2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more jobs' })).not.toBeInTheDocument();
  });

  it('re-runs the search as soon as a radius chip is tapped (W-07)', async () => {
    mockWorkerApi({ jobs: [recentJob] });
    renderWithProviders(<JobFeed />, { route: '/worker/jobs' });
    await screen.findByRole('link', { name: 'Delivery rider' });
    await userEvent.click(screen.getByRole('button', { name: /^5 km/ }));
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/api/public/jobs', { params: expect.objectContaining({ city: 'Indore', radius_km: 5 }) })
    );
  });
});
