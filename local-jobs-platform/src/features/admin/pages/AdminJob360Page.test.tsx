import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { AdminJob360Page } from './AdminJob360Page';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const JOB = {
  id: 'j1', employer_id: 'e1', title: 'Night cook', description: 'Cook meals', status: 'open', city: 'Indore', state: null, employment_type: 'full-time',
  salary_min: 12000, salary_max: 15000, salary_type: 'monthly', vacancies: 2, required_skills: ['cooking'], contact_phone: null, contact_email: null, contact_person: null,
  created_at: '2026-12-18T10:00:00Z', approved_at: null, moderation_reasons: ['risky_phrase'], moderation_phrases: ['registration fee'], rejection_reason: null,
  rejection_note: null, rejected_at: null, business_name: 'Raju Stores', employer_city: 'Indore', employer_verification: 'approved', employer_banned_at: null, employer_in_good_standing: true,
};
const DATA = {
  job: JOB,
  history: [{ id: 'h1', action: 'close_application', details: { reason_code: 'duplicate', note: 'Same person' }, created_at: '2026-12-19T10:00:00Z', actor_name: '9000000099' }],
  applications: [{ id: 'a1', worker_id: 'w1', worker_name: 'Asha', worker_city: 'Indore', status: 'pending', closed_reason: null, created_at: '2026-12-19T10:00:00Z' },
    { id: 'a2', worker_id: 'w2', worker_name: 'Mohan', worker_city: 'Indore', status: 'rejected', closed_reason: 'admin_removed', created_at: '2026-12-19T10:00:00Z' }],
  interviews: [{ id: 'i1', worker_id: 'w1', worker_name: 'Asha', scheduled_at: '2026-12-30T10:00:00Z', interview_type: 'call', status: 'scheduled', worker_response: 'pending' }],
  invites: [{ id: 'v1', worker_id: 'w3', worker_name: 'Geeta', score: 82, created_at: '2026-12-19T10:00:00Z' }],
  matches: {
    suggested: [{ worker_id: 'w4', worker_name: 'Kiran', worker_city: 'Indore', score: 88, tier: 'good', distance_km: 3.2 }],
    hidden: [{ worker_id: 'w5', worker_name: 'Bhola', reason_code: 'duplicate', note: null, created_at: '2026-12-19T10:00:00Z' }],
  },
  reports: [{ id: 'r1', reason: 'spam', description: 'Looks fake', status: 'pending', created_at: '2026-12-19T10:00:00Z', reporter_name: 'Asha' }],
};

function setup(permissions = ['jobs.moderate'], data = DATA) {
  vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: { success: true, data: url === '/api/admin/me' ? { role: 'moderator', permissions } : data } }));
  vi.mocked(api.put).mockReset().mockResolvedValue({ data: { success: true, data: {} } });
  vi.mocked(api.delete).mockReset().mockResolvedValue({ data: { success: true, data: {} } });
  renderWithProviders(<Routes><Route path="/admin/jobs/:jobId" element={<AdminJob360Page />} /></Routes>, { route: '/admin/jobs/j1' });
}

const dialogOf = async (name: string) => within(await screen.findByRole('dialog', { name }));

describe('AdminJob360Page', () => {
  it('shows the job, every group of people with names that link to their page, and the history in words', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Night cook' })).toBeInTheDocument();
    expect(screen.getByText('Matched: registration fee')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Geeta' })).toHaveAttribute('href', '/admin/users/w3');
    expect(screen.getAllByRole('link', { name: 'Asha' })[0]).toHaveAttribute('href', '/admin/users/w1');
    expect(screen.getByRole('link', { name: 'Kiran' })).toHaveAttribute('href', '/admin/users/w4');
    expect(screen.getByText('Closed by an admin')).toBeInTheDocument();
    expect(screen.getByText('Application closed')).toBeInTheDocument();
    expect(screen.getByText('Reason: It already exists. Same person')).toBeInTheDocument();
    expect(screen.getByText('Hidden: It already exists')).toBeInTheDocument();
  });

  it('hides every action from a role that cannot moderate jobs', async () => {
    setup([]);
    await screen.findByRole('heading', { name: 'Night cook' });
    expect(screen.queryByRole('button', { name: 'Take down' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hide' })).not.toBeInTheDocument();
  });

  it('will not close a job without a reason, then sends the reason code', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Close job' }));
    const dialog = await dialogOf('Why are you closing this job?');
    await userEvent.click(dialog.getByRole('button', { name: 'Close job' }));
    expect(dialog.getByText('Choose a reason or write one.')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole('button', { name: 'It breaks our posting rules' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Close job' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/jobs/j1/close', { reason_code: 'policy_violation' }));
  });

  it('asks before marking a job as filled', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as filled' }));
    expect(api.put).not.toHaveBeenCalled();
    await userEvent.click((await dialogOf('Mark this job as filled?')).getByRole('button', { name: 'Mark as filled' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/jobs/j1/fill', {}));
  });

  it('takes the job down with a reason and marks a flagged job as checked', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Take down' }));
    const dialog = await dialogOf('Why are you rejecting?');
    await userEvent.click(dialog.getByRole('button', { name: 'It asks candidates for money' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Reject 1' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/jobs/j1/reject', { reason_code: 'asks_for_money' }));

    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await userEvent.click((await dialogOf('Mark this job as checked?')).getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/jobs/j1/approve'));
  });

  it('offers reopen only on a closed job and restore only on a taken-down one', async () => {
    setup(['jobs.moderate'], { ...DATA, job: { ...JOB, status: 'closed', moderation_reasons: [] } });
    expect(await screen.findByRole('button', { name: 'Reopen job' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close job' })).not.toBeInTheDocument();
  });

  it('puts back a job that was taken down', async () => {
    setup(['jobs.moderate'], { ...DATA, job: { ...JOB, status: 'cancelled', moderation_reasons: [], rejection_reason: 'duplicate', rejected_at: '2026-12-19T10:00:00Z' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Put back live' }));
    await userEvent.click((await dialogOf('Put this job back live?')).getByRole('button', { name: 'Put back live' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/jobs/j1/restore', {}));
  });

  it('needs a reason to correct the details and sends only what changed', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Correct details' }));
    const dialog = await dialogOf('Correct this job');
    await userEvent.clear(dialog.getByLabelText('Title'));
    await userEvent.type(dialog.getByLabelText('Title'), 'Cook for night shift');
    await userEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
    expect(dialog.getByText('Write why you are changing it.')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    await userEvent.type(dialog.getByLabelText('Why are you changing it?'), 'Title was misleading');
    await userEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/jobs/j1/edit', { title: 'Cook for night shift', reason: 'Title was misleading' }));
  });

  it('closes an application with a reason and reopens a closed one after a confirmation', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Night cook' });
    await userEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]!);
    const dialog = await dialogOf('Close this application?');
    await userEvent.click(dialog.getByRole('button', { name: 'It already exists' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Close application' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/applications/a1/close', { reason_code: 'duplicate' }));

    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    await userEvent.click((await dialogOf('Reopen this application?')).getByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/applications/a2/reopen', {}));
  });

  it('cancels an interview and revokes an invite, each with a reason', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    let dialog = await dialogOf('Cancel this interview?');
    await userEvent.click(dialog.getByRole('button', { name: 'It looks like a scam' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel interview' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/interviews/i1/cancel', { reason_code: 'looks_like_scam' }));

    await userEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    dialog = await dialogOf('Revoke this invite?');
    await userEvent.click(dialog.getByRole('button', { name: 'It already exists' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Revoke invite' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/admin/invites/v1', { data: { reason_code: 'duplicate' } }));
  });

  it('hides a suggested worker and shows a hidden one again', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Hide' }));
    const dialog = await dialogOf('Hide this worker from the suggestions?');
    await userEvent.click(dialog.getByRole('button', { name: 'It breaks our posting rules' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Hide worker' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/jobs/j1/matches/exclude', { worker_id: 'w4', reason_code: 'policy_violation' }));

    await userEvent.click(screen.getByRole('button', { name: 'Show again' }));
    await userEvent.click((await dialogOf('Show this worker again?')).getByRole('button', { name: 'Show again' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/admin/jobs/j1/matches/w5'));
  });
});
