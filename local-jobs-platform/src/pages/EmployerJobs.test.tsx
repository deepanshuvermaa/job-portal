import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../services/api';
import { renderWithProviders } from '../test/render';
import { EmployerJobs } from './EmployerJobs';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), put: vi.fn() } }));

const JOBS = [
  { id: 'j-open', title: 'Shop Helper', city: 'Kanpur', status: 'open', salary_min: 9000, salary_max: 11000, salary_type: 'monthly' },
  { id: 'j-draft', title: 'Cook', city: 'Kanpur', status: 'draft' },
  { id: 'j-held', title: 'Rider', city: 'Kanpur', status: 'draft', moderation_reasons: ['risky_phrase'] },
  { id: 'j-filled', title: 'Driver', city: 'Kanpur', status: 'filled' },
  { id: 'j-closed', title: 'Guard', city: 'Kanpur', status: 'closed' },
];

function setup() {
  vi.mocked(api.get).mockImplementation(() => Promise.resolve({ data: { success: true, data: JOBS } }));
  vi.mocked(api.put).mockImplementation(() => Promise.resolve({ data: { success: true, data: { message: 'ok' } } }));
  renderWithProviders(<EmployerJobs />);
}

describe('EmployerJobs', () => {
  it('labels each job with its canonical status', async () => {
    setup();
    expect(await screen.findByText('Shop Helper')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.getAllByText('Awaiting approval')).toHaveLength(2);
    expect(screen.getByText('Our team is checking this job. It will go live soon.')).toBeInTheDocument();
  });

  it('marks a held job as under review and says why (E-14)', async () => {
    setup();
    await screen.findByText('Rider');
    expect(screen.getAllByText('Under review')).toHaveLength(1);
    expect(screen.getByText(/words often used in job scams/)).toBeInTheDocument();
  });

  it('offers Edit on open and waiting jobs only (E-04)', async () => {
    setup();
    await screen.findByText('Shop Helper');
    const hrefs = screen.getAllByRole('link', { name: 'Edit' }).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/employer/jobs/j-open/edit', '/employer/jobs/j-draft/edit', '/employer/jobs/j-held/edit']);
  });

  it('confirms before closing a job, then closes it', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Close job' }));
    const dialog = screen.getByRole('dialog', { name: 'Close "Shop Helper"?' });
    expect(api.put).not.toHaveBeenCalledWith('/api/employers/jobs/j-open/close', undefined);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close job' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/employers/jobs/j-open/close', undefined));
  });

  it('extends an open job without asking', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep open 30 more days' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/employers/jobs/j-open/extend', { days: 30 }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
