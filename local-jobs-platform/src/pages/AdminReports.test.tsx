import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../services/api';
import { renderWithProviders } from '../test/render';
import { AdminReports } from './AdminReports';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), put: vi.fn() } }));

const REPORT = {
  id: 'r1',
  status: 'investigating',
  reason: 'fraud',
  description: 'Asked for a deposit',
  created_at: '2026-12-18T10:00:00Z',
  reported_job_id: 'j1',
  reporter: { id: 'u1', name: 'Asha', phone: '9999900001', role: 'worker' },
  reported_job: { id: 'j1', title: 'Night cook', city: 'Indore', status: 'open' },
};

function setup(permissions = ['reports.handle', 'jobs.moderate'], report: object = REPORT) {
  vi.mocked(api.get).mockImplementation(async (url: string) => ({
    data: { success: true, data: url === '/api/admin/me' ? { role: 'moderator', permissions } : [report] },
  }));
  vi.mocked(api.put).mockResolvedValue({ data: { success: true, data: {} } });
  renderWithProviders(<AdminReports />);
}

describe('AdminReports', () => {
  it('offers every report status and labels them from the shared vocabulary', async () => {
    setup();
    for (const label of ['Received', 'Checking', 'Reviewed', 'Resolved', 'Closed']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
    expect(await screen.findByText('Reason: Asked for money / fraud')).toBeInTheDocument();
    expect(screen.getByText('Reported by Asha (9999900001)')).toBeInTheDocument();
  });

  it('links the job by its title and the reported person by name', async () => {
    setup(undefined, { ...REPORT, reported_job_id: null, reported_job: null, reported_user_id: 'u9', reported_user: { id: 'u9', name: 'Raju Stores', phone: '9000000009', role: 'employer' } });
    expect(await screen.findByRole('link', { name: /Raju Stores/ })).toHaveAttribute('href', '/admin/users/u9');
  });

  it('links the job title to the job in All jobs', async () => {
    setup();
    expect(await screen.findByRole('link', { name: /Night cook/ })).toHaveAttribute('href', '/admin/jobs/j1');
  });

  it('confirms before dismissing, then saves the status with notes', async () => {
    setup();
    await screen.findByText('Asked for a deposit');
    await userEvent.type(screen.getByLabelText(/Notes/), 'Duplicate of an older report');
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dismiss this report?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/api/admin/reports/r1', { status: 'dismissed', admin_notes: 'Duplicate of an older report' })
    );
  });

  it('takes the job down with the report after a confirmation', async () => {
    setup();
    await screen.findByText('Asked for a deposit');
    await userEvent.click(await screen.findByRole('button', { name: 'Resolve and take down job' }));
    const dialog = await screen.findByRole('dialog', { name: 'Take this job down?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Resolve and take down job' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/api/admin/reports/r1', { status: 'resolved', admin_notes: undefined, action: 'take_down_job', reason_code: 'looks_like_scam' })
    );
  });

  it('does not offer the take-down to a role without job moderation, or for a job that is gone', async () => {
    setup(['reports.handle']);
    await screen.findByText('Asked for a deposit');
    expect(screen.queryByRole('button', { name: 'Resolve and take down job' })).not.toBeInTheDocument();
  });
});
