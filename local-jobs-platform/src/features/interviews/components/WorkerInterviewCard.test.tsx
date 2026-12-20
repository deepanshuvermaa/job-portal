import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import type { Interview } from '../api';
import { WorkerInterviewCard } from './WorkerInterviewCard';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const interview: Interview = {
  id: 'int-1',
  application_id: 'app-1',
  job_id: 'job-1',
  interview_type: 'in-person',
  scheduled_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  duration_minutes: 30,
  location: 'Shop 4, Vijay Nagar',
  status: 'scheduled',
  worker_response: 'pending',
  job: { id: 'job-1', title: 'Delivery Rider' },
  employer: { business_name: 'Quick Mart' },
};

describe('WorkerInterviewCard', () => {
  it('accepts with one tap', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: {} } });
    renderWithProviders(<WorkerInterviewCard interview={interview} />);
    await userEvent.click(screen.getByRole('button', { name: "I'll be there" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/interviews/int-1/respond', { response: 'accepted', note: undefined }));
  });

  it('asks for another time with chips, and insists on a choice', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: {} } });
    renderWithProviders(<WorkerInterviewCard interview={interview} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ask for another time' }));
    const send = screen.getByRole('button', { name: 'Send request' });
    expect(send).toBeEnabled();
    await userEvent.click(send);
    expect(screen.getByText('Choose at least one option.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Evening' }));
    await userEvent.click(send);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/interviews/int-1/respond', { response: 'reschedule_requested', note: 'Evening' }));
  });

  it('offers a calendar file with the interview, and hides the answers once one is given', () => {
    renderWithProviders(<WorkerInterviewCard interview={{ ...interview, worker_response: 'accepted' }} />);
    const link = screen.getByRole('link', { name: 'Add to calendar' });
    expect(link.getAttribute('href')).toContain('data:text/calendar');
    expect(link).toHaveAttribute('download', 'interview-int-1.ics');
    expect(screen.getByText('You said you will come.')).toBeInTheDocument();
  });

  it('asks before declining, and sends nothing when the worker keeps the interview', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: {} } });
    renderWithProviders(<WorkerInterviewCard interview={interview} />);
    const callsBefore = vi.mocked(api.post).mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Say no to this interview?')).toBeInTheDocument();
    expect(vi.mocked(api.post).mock.calls.length).toBe(callsBefore);
    await userEvent.click(within(dialog).getByRole('button', { name: /cancel|keep/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(vi.mocked(api.post).mock.calls.length).toBe(callsBefore);

    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/interviews/int-1/respond', { response: 'declined', note: undefined }));
  });
});
