import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { api } from '../services/api';
import { renderWithProviders } from '../test/render';
import { JobDetails } from './JobDetails';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const JOB = {
  id: 'job-1',
  title: 'Delivery Rider',
  city: 'Indore',
  salary_min: 12000,
  salary_max: 15000,
  salary_type: 'monthly',
  contact_person: 'Suresh',
  // An older backend still sends this; the page must never show it (CONTRACTS §4).
  contact_phone: '9876543210',
  employer: { business_name: 'Quick Mart' },
};

function renderJob(job: object = JOB, applied: object = { applied: false, status: null }) {
  vi.mocked(api.get).mockImplementation((url: string) =>
    Promise.resolve({ data: { success: true, data: url.endsWith('/is-applied') ? applied : job } })
  );
  renderWithProviders(
    <Routes>
      <Route path="/worker/jobs/:jobId" element={<JobDetails />} />
    </Routes>,
    { route: '/worker/jobs/job-1' }
  );
}

describe('JobDetails', () => {
  it('never shows the employer phone number', async () => {
    renderJob();
    expect(await screen.findByRole('heading', { level: 1, name: 'Job details' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Delivery Rider' })).toBeInTheDocument();
    expect(screen.queryByText(/9876543210/)).not.toBeInTheDocument();
    expect(screen.getByText('Suresh')).toBeInTheDocument();
  });

  it('offers a one-tap report next to the safety warning', async () => {
    renderJob();
    const report = await screen.findByRole('link', { name: 'Report this job' });
    expect(report).toHaveAttribute('href', '/report/job/job-1');
    expect(screen.getByText('Never pay money to get a job')).toBeInTheDocument();
  });

  it('shows pay in the Indian format with its period', async () => {
    renderJob();
    expect(await screen.findByText('₹12,000–15,000 / month')).toBeInTheDocument();
  });

  it('lets a worker who withdrew apply again, with a live counter on the message', async () => {
    renderJob(JOB, { applied: false, status: 'withdrawn' });
    expect(await screen.findByText('You withdrew this application')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Apply again' }));
    const message = screen.getByLabelText(/Message to the employer/);
    expect(message).toHaveAttribute('maxlength', '500');
    await userEvent.type(message, 'Ready to join');
    expect(screen.getByText(/13\/500/)).toBeInTheDocument();
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: { application_id: 'app-1' } } });
    await userEvent.click(screen.getByRole('button', { name: 'Apply now' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/workers/jobs/job-1/apply', { cover_letter: 'Ready to join', expected_salary: null }));
  });

  it('sends one apply for a double tap and shows it went through (QW-06)', async () => {
    let finish: (value: unknown) => void = () => undefined;
    vi.mocked(api.post).mockImplementation(() => new Promise(resolve => (finish = resolve)));
    renderJob();
    const button = await screen.findByRole('button', { name: 'Apply now' });
    // Two taps in the same frame, before React can show the button as busy.
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(api.post).toHaveBeenCalledTimes(1);
    finish({ data: { success: true, data: { id: 'app-1' } } });
    expect(await screen.findByText('You have applied')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('still says "You have applied" for a live application', async () => {
    renderJob(JOB, { applied: true, status: 'pending' });
    expect(await screen.findByText('You have applied')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply again' })).not.toBeInTheDocument();
  });

  it('shows the job facts and a closed banner, with no apply form, for a job that filled', async () => {
    renderJob({ ...JOB, status: 'filled' });
    expect(await screen.findByText('This job has been filled')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Delivery Rider' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Find other jobs' })).toHaveAttribute('href', '/worker/jobs');
    expect(screen.queryByRole('button', { name: 'Apply now' })).not.toBeInTheDocument();
  });
});
