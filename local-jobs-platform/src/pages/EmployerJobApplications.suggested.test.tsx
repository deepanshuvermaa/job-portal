import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { api } from '../services/api';
import { renderWithProviders } from '../test/render';
import { EmployerJobApplications } from './EmployerJobApplications';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

const reply = (data: unknown, extra: Record<string, unknown> = {}) => Promise.resolve({ data: { success: true, data, ...extra } });

function serve(jobStatus: string) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/api/jobs/job-1') return reply({ id: 'job-1', title: 'Delivery Driver', status: jobStatus });
    if (url === '/api/employers/jobs/job-1/applications') return reply([]);
    if (url === '/api/employers/jobs/job-1/suggested-workers') {
      return reply(
        [{ user_id: 'w-1', full_name: 'Ravi Kumar', city: 'Pune', skills: ['driving'], experience_years: 3, photo_url: null, verification_status: 'approved', score: 91, tier: 'good', reasons: { pay: 'fits' }, invited_at: null, unlocked: false }],
        { pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } },
      );
    }
    if (url === '/api/unlocks') return reply({ worker_ids: [] });
    if (url === '/api/payments/credits') return reply({ credits_remaining: 3, credits_used: 0, transactions: [] });
    if (url === '/api/billing/status') return reply({ employer_payments: true, worker_payments: false, free_active_job_limit: 10 });
    return reply([]);
  });
}

const open = () =>
  renderWithProviders(
    <Routes>
      <Route path="/employer/jobs/:jobId/applications" element={<EmployerJobApplications />} />
    </Routes>,
    { route: '/employer/jobs/job-1/applications' },
  );

describe('Applicants and Suggested workers on an employer job', () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it('opens on Applicants and switches to the suggested workers of an open job', async () => {
    serve('open');
    open();
    expect(await screen.findByText('No applicants yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Applicants', pressed: true })).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith('/api/employers/jobs/job-1/suggested-workers', expect.anything());

    await userEvent.click(await screen.findByRole('button', { name: 'Suggested workers' }));
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.queryByText('No applicants yet')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Invite to apply' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Applicants' }));
    expect(await screen.findByText('No applicants yet')).toBeInTheDocument();
  });

  it('offers no suggestions for a job that is closed', async () => {
    serve('closed');
    open();
    expect(await screen.findByText('No applicants yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suggested workers' })).not.toBeInTheDocument();
  });
});
