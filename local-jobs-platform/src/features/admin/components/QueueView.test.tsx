import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import toast from 'react-hot-toast';
import { QueueView } from './QueueView';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const WORKERS = [
  { id: 'w1', user_id: 'w1', full_name: 'Ramesh', city: 'Indore', state: 'MP', phone: '9000000001', aadhaar_last4: '1234', ocr_verified: true, queued_at: '2026-12-18T10:00:00Z', age_hours: 60, sla: 'red' },
  { id: 'w2', user_id: 'w2', full_name: 'Sita', city: 'Bhopal', state: 'MP', phone: '9000000002', aadhaar_last4: null, ocr_verified: false, queued_at: '2026-12-20T10:00:00Z', age_hours: 3, sla: 'ok' },
];

function setup(permissions: string[] = ['queues.view', 'verification.decide']) {
  vi.mocked(api.get).mockImplementation(async (url: string) =>
    ({ data: { data: url === '/api/admin/me' ? { role: 'moderator', permissions } : WORKERS } })
  );
  vi.mocked(api.post).mockResolvedValue({ data: { data: { decided: ['w1'], skipped: [], blocked: [] } } });
  return renderWithProviders(<QueueView queue="worker_id_check" />);
}

beforeEach(() => vi.clearAllMocks());

describe('QueueView', () => {
  it('shows how long each person has waited, with words as well as colour', async () => {
    setup();
    expect(await screen.findByText('Ramesh')).toBeInTheDocument();
    expect(screen.getByText('Waiting 2 days')).toBeInTheDocument();
    expect(screen.getByText('Over 48 hours')).toBeInTheDocument();
    expect(screen.getByText(/Aadhaar ending 1234/)).toBeInTheDocument();
  });

  it('says why each ID waits and puts the name read from the ID under the profile name', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => ({
      data: {
        data: url === '/api/admin/me'
          ? { role: 'moderator', permissions: ['queues.view'] }
          : [{ ...WORKERS[0], id_check: 'name_mismatch', aadhaar_name: 'RAVI KUMAR' }, { ...WORKERS[1], id_check: null, aadhaar_name: null }],
      },
    }));
    renderWithProviders(<QueueView queue="worker_id_check" />);
    expect(await screen.findByText('Name on ID: RAVI KUMAR')).toBeInTheDocument();
    expect(screen.getByText('Name on the ID does not match the profile')).toBeInTheDocument();
    expect(screen.getByText('No automatic result yet. Look at the ID yourself.')).toBeInTheDocument();
  });

  it('will not reject without a reason, then sends the chosen reason', async () => {
    setup();
    await screen.findByText('Ramesh');
    await userEvent.click(await screen.findAllByRole('button', { name: 'Reject' }).then((b) => b[0]));
    const dialog = await screen.findByRole('dialog', { name: 'Why are you rejecting?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject 1' }));
    expect(within(dialog).getByText('Choose a reason or write one.')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'The documents are not clear' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject 1' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/api/admin/queues/worker_id_check/decisions', { ids: ['w1'], decision: 'reject', reason_code: 'docs_unclear' })
    );
  });

  it('approves several selected people in one action', async () => {
    setup();
    await screen.findByText('Ramesh');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve 2' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/api/admin/queues/worker_id_check/decisions', { ids: ['w1', 'w2'], decision: 'approve' })
    );
  });

  it('offers no decisions to a role that may only look', async () => {
    setup(['queues.view']);
    await screen.findByText('Ramesh');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByText('Your role can view this queue only.')).toBeInTheDocument();
  });

  it('names who a bulk approval decides, five at most, then how many more', async () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ ...WORKERS[1], id: `x${i}`, user_id: `x${i}`, full_name: `Person ${i}` }));
    vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: { data: url === '/api/admin/me' ? { role: 'moderator', permissions: ['queues.view', 'verification.decide'] } : many } }));
    renderWithProviders(<QueueView queue="worker_id_check" />);
    await screen.findByText('Person 0');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    await userEvent.click(screen.getByRole('button', { name: 'Approve 7' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Person 0, Person 1, Person 2, Person 3, Person 4 \+2 more/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Person 5/)).not.toBeInTheDocument();
  });

  it('says "1 was" or "3 were" already decided, and does not claim 0 done', async () => {
    setup();
    vi.mocked(api.post).mockResolvedValue({ data: { data: { decided: [], skipped: ['w1'], blocked: [] } } });
    await screen.findByText('Ramesh');
    await userEvent.click(screen.getAllByRole('button', { name: 'Approve' })[0]!);
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('1 was already decided by someone else.'));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('lists a live flagged job with a Live badge, a link to its page and checked / take-down buttons', async () => {
    const job = { id: 'j1', employer_id: 'e1', status: 'open', title: 'Night cook', description: 'Cook', city: 'Indore', business_name: 'Raju', employer_verification: 'pending', moderation_reasons: ['risky_phrase'], moderation_phrases: ['fee'], queued_at: '2026-12-20T10:00:00Z', age_hours: 3, sla: 'ok' };
    vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: { data: url === '/api/admin/me' ? { role: 'moderator', permissions: ['queues.view', 'jobs.moderate'] } : [job] } }));
    vi.mocked(api.post).mockResolvedValue({ data: { data: { decided: ['j1'], skipped: [], blocked: [] } } });
    renderWithProviders(<QueueView queue="flagged_jobs" />);
    expect(await screen.findByText('Night cook')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the job' })).toHaveAttribute('href', '/admin/jobs/j1');
    expect(screen.getByRole('button', { name: 'Take down' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/admin/queues/flagged_jobs/decisions', { ids: ['j1'], decision: 'approve' }));
  });
});
