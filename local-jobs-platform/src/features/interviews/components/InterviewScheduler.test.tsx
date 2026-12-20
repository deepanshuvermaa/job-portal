import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { InterviewScheduler } from './InterviewScheduler';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const outOfCredits = new AxiosError('402', 'ERR', undefined, undefined, {
  status: 402,
  data: { success: false, error: 'Insufficient credits', code: 'INSUFFICIENT_CREDITS' },
  statusText: '',
  headers: {},
  config: { headers: new AxiosHeaders() },
});

function setup() {
  const onClose = vi.fn();
  renderWithProviders(<InterviewScheduler open applicationId="app-1" workerName="Ramesh" jobTitle="Driver" onClose={onClose} />);
  return { onClose };
}

const fillTomorrowAt = (time: string) => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` } });
  fireEvent.change(screen.getByLabelText(/^Time/), { target: { value: time } });
};

describe('InterviewScheduler', () => {
  it('keeps the primary action enabled and explains what is missing on submit', async () => {
    setup();
    const callsBefore = vi.mocked(api.post).mock.calls.length;
    const submit = screen.getByRole('button', { name: 'Schedule interview' });
    expect(submit).toBeEnabled();
    await userEvent.click(submit);
    expect(screen.getByText('Choose a date.')).toBeInTheDocument();
    expect(screen.getByText('Enter the interview address.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Date/)).toHaveFocus();
    expect(vi.mocked(api.post).mock.calls.length).toBe(callsBefore);
  });

  it('sends the interview and closes on success', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: { id: 'int-1' } } });
    const { onClose } = setup();
    fillTomorrowAt('11:00');
    await userEvent.type(screen.getByLabelText(/Address for the interview/), 'Shop 4, Station Road');
    await userEvent.click(screen.getByRole('button', { name: 'Schedule interview' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith(
      '/api/interviews/schedule',
      expect.objectContaining({ application_id: 'app-1', interview_type: 'in-person', duration_minutes: 30, location: 'Shop 4, Station Road' })
    );
  });

  it('offers to buy credits when the server answers 402 INSUFFICIENT_CREDITS', async () => {
    vi.mocked(api.post).mockRejectedValue(outOfCredits);
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Phone call/ }));
    fillTomorrowAt('15:30');
    await userEvent.click(screen.getByRole('button', { name: 'Schedule interview' }));
    expect(await screen.findByText("You don't have any credits left.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buy credits' })).toHaveAttribute('href', '/employer/pricing');
  });
});

describe('InterviewScheduler double booking', () => {
  it('says so when the worker already has an interview booked (INTERVIEW_ALREADY_SCHEDULED)', async () => {
    vi.mocked(api.post).mockRejectedValue(
      new AxiosError('409', 'ERR', undefined, undefined, {
        status: 409,
        data: { success: false, error: 'x', code: 'INTERVIEW_ALREADY_SCHEDULED' },
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
      })
    );
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Phone call/ }));
    fillTomorrowAt('15:30');
    await userEvent.click(screen.getByRole('button', { name: 'Schedule interview' }));
    expect(await screen.findByText('This worker already has an interview booked. Change or cancel it first.')).toBeInTheDocument();
  });
});

describe('InterviewScheduler credit note', () => {
  // The credit note only shows once the billing status says employers pay (m1).
  beforeEach(() => {
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/api/billing/status' ? Promise.resolve({ data: { success: true, data: { employer_payments: true, worker_payments: false, free_active_job_limit: 10 } } }) : Promise.reject(new Error(`unexpected GET ${url}`))
    );
  });

  it('warns that booking uses a credit', async () => {
    renderWithProviders(<InterviewScheduler open applicationId="app-1" workerName="Ramesh" jobTitle="Driver" onClose={() => undefined} />);
    expect(await screen.findByText("Uses 1 credit and unlocks this worker's contact.")).toBeInTheDocument();
  });

  it('says booking is free once the worker is unlocked', async () => {
    renderWithProviders(<InterviewScheduler open prepaid applicationId="app-1" workerName="Ramesh" jobTitle="Driver" onClose={() => undefined} />);
    expect(await screen.findByText('Free: contact already unlocked.')).toBeInTheDocument();
    expect(screen.queryByText(/Uses 1 credit/)).not.toBeInTheDocument();
  });
});

describe('InterviewScheduler date limit (E-20)', () => {
  const daysAhead = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  it('stops the date picker 90 days out and refuses a typed date beyond it', async () => {
    setup();
    const callsBefore = vi.mocked(api.post).mock.calls.length;
    const date = screen.getByLabelText(/^Date/);
    expect(date).toHaveAttribute('max', daysAhead(90));
    fireEvent.change(date, { target: { value: daysAhead(120) } });
    fireEvent.change(screen.getByLabelText(/^Time/), { target: { value: '11:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Phone call' }));
    await userEvent.click(screen.getByRole('button', { name: 'Schedule interview' }));
    expect(screen.getByText('Choose a date within the next 90 days.')).toBeInTheDocument();
    expect(vi.mocked(api.post).mock.calls.length).toBe(callsBefore);
  });
});

describe('InterviewScheduler after booking (E-01)', () => {
  it('refreshes the unlocked-workers list, so the phone shows as unlocked', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: { id: 'int-1' } } });
    const { queryClient } = renderWithProviders(
      <InterviewScheduler open applicationId="app-1" workerName="Ramesh" jobTitle="Driver" onClose={() => undefined} />
    );
    const refresh = vi.spyOn(queryClient, 'invalidateQueries');
    await userEvent.click(screen.getByRole('button', { name: 'Phone call' }));
    fillTomorrowAt('15:30');
    await userEvent.click(screen.getByRole('button', { name: 'Schedule interview' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledWith({ queryKey: ['unlocks'] }));
  });
});
