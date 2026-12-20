import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { AxiosError, AxiosHeaders } from 'axios';
import { Route, Routes } from 'react-router-dom';
import { api } from '../services/api';
import { renderWithProviders } from '../test/render';
import { PostJob } from './PostJob';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

const rejection = (status: number, body: unknown) =>
  new AxiosError('fail', 'ERR', undefined, undefined, { status, data: body, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } });

async function fillRequired(description = 'Deliver parcels in the city') {
  await userEvent.type(screen.getByLabelText(/^Job title/), 'Delivery Rider');
  await userEvent.selectOptions(screen.getByLabelText(/^Type of work/), 'delivery');
  if (description) await userEvent.type(screen.getByLabelText(/^Work details/), description);
  await userEvent.type(screen.getByLabelText(/^City/), 'Indore');
}

describe('PostJob', () => {
  it('keeps the submit button enabled and explains what is missing', async () => {
    renderWithProviders(<PostJob />);
    const callsBefore = vi.mocked(api.post).mock.calls.length;
    const submit = screen.getByRole('button', { name: 'Post job' });
    expect(submit).toBeEnabled();
    await userEvent.click(submit);
    expect(screen.getByText('Enter a job title.')).toBeInTheDocument();
    expect(screen.getByText('Choose the type of work.')).toBeInTheDocument();
    expect(screen.getByText('Enter the city.')).toBeInTheDocument();
    expect(screen.getByText('Write what the person will do.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Job title/)).toHaveFocus();
    expect(screen.getByLabelText(/^Job title/)).toHaveAttribute('aria-invalid', 'true');
    expect(vi.mocked(api.post).mock.calls.length).toBe(callsBefore);
  });

  it('rejects a pay range that runs backwards', async () => {
    renderWithProviders(<PostJob />);
    await userEvent.type(screen.getByLabelText(/^Pay from/), '15000');
    await userEvent.type(screen.getByLabelText(/^Pay up to/), '9000');
    await userEvent.click(screen.getByRole('button', { name: 'Post job' }));
    expect(screen.getByText('Maximum pay should be more than minimum pay.')).toBeInTheDocument();
  });

  it('posts the job with the fields the backend expects', async () => {
    vi.mocked(api.post).mockImplementation(() => Promise.resolve({ data: { success: true, data: { id: 'new' } } }));
    renderWithProviders(<PostJob />);
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: 'Food Provided' }));
    await userEvent.click(screen.getByRole('button', { name: 'Post job' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/api/employers/jobs',
        expect.objectContaining({ title: 'Delivery Rider', job_type: 'delivery', city: 'Indore', experience_required: 0, salary_type: 'monthly' })
      )
    );
  });

  it('stops a pay above ₹10,00,000 before sending, and says which field', async () => {
    renderWithProviders(<PostJob />);
    const callsBefore = vi.mocked(api.post).mock.calls.length;
    await fillRequired();
    await userEvent.type(screen.getByLabelText(/^Pay up to/), '99999999999');
    await userEvent.click(screen.getByRole('button', { name: 'Post job' }));
    expect(screen.getByText('Pay must be between ₹1 and ₹10,00,000.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Pay up to/)).toHaveFocus();
    expect(vi.mocked(api.post).mock.calls.length).toBe(callsBefore);
  });

  it('marks the field the server rejected instead of a generic box', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(rejection(400, { code: 'VALIDATION_ERROR', errors: [{ path: 'description', message: 'This field is required' }] }));
    renderWithProviders(<PostJob />);
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: 'Post job' }));
    expect(await screen.findByText('Write what the person will do.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Work details/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(/Some details are not right/)).not.toBeInTheDocument();
  });

  it('names the plan limit and links to the plans (E-12)', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(rejection(403, { code: 'PLAN_LIMIT', details: { limit: 1 } }));
    renderWithProviders(<PostJob />);
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: 'Post job' }));
    expect(await screen.findByText("You have reached your plan's limit of 1 active jobs.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute('href', '/employer/pricing');
    expect(screen.getByRole('link', { name: 'My jobs' })).toHaveAttribute('href', '/employer/jobs');
  });

  it('words the free-mode limit without a pricing link', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(rejection(403, { code: 'PLAN_LIMIT', details: { limit: 10, free: true } }));
    renderWithProviders(<PostJob />);
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: 'Post job' }));
    expect(await screen.findByText('You can have up to 10 active jobs at a time.')).toBeInTheDocument();
    expect(screen.getByText('Close one to post another.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'See plans' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My jobs' })).toHaveAttribute('href', '/employer/jobs');
  });

  it.each([
    [{ status: 'open' }, 'Your job is live.'],
    [{ status: 'open', moderation_reasons: ['risky_phrase'] }, 'Your job is live. Our team will check it, because it mentions money or fees.'],
    [{ status: 'open', moderation_reasons: ['new_employer'] }, 'Your job is live.'],
    [{ status: 'draft', moderation_reasons: ['risky_phrase'] }, 'Your job went back for a quick check because it mentions money or fees.'],
    [{ status: 'draft', moderation_reasons: ['new_employer'] }, 'We are checking your job. It goes live after a quick review, usually within a few hours.'],
    [{ status: 'draft' }, 'Job posted. It will go live after our team checks it.'],
  ])('tells the employer what happened to the job: %j', async (job, message) => {
    const success = vi.spyOn(toast, 'success');
    vi.mocked(api.post).mockResolvedValueOnce({ data: { success: true, data: { id: 'new', ...job } } });
    renderWithProviders(<PostJob />);
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: 'Post job' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith(message));
  });

  it('caps the job title at the length the server accepts', () => {
    renderWithProviders(<PostJob />);
    expect(screen.getByLabelText(/^Job title/)).toHaveAttribute('maxlength', '150');
  });
});

describe('PostJob in edit mode (E-04)', () => {
  const JOB = { id: 'j1', title: 'Cook', description: 'Make tiffin', job_type: 'cook', city: 'Pune', status: 'open', salary_min: 9000, salary_max: 12000, salary_type: 'monthly' };

  const renderEdit = (job: object = JOB) => {
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/api/employers/jobs/j1' ? Promise.resolve({ data: { success: true, data: job } }) : Promise.reject(new Error(`unexpected GET ${url}`))
    );
    return renderWithProviders(
      <Routes>
        <Route path="/employer/jobs/:jobId/edit" element={<PostJob />} />
      </Routes>,
      { route: '/employer/jobs/j1/edit' }
    );
  };

  it('opens with the saved values and saves them with PUT', async () => {
    const success = vi.spyOn(toast, 'success');
    vi.mocked(api.put).mockResolvedValueOnce({ data: { success: true, data: { message: 'Job updated', status: 'open' } } });
    renderEdit();
    const title = await screen.findByLabelText(/^Job title/);
    expect(title).toHaveValue('Cook');
    expect(screen.getByLabelText(/^Pay up to/)).toHaveValue('12000');
    await userEvent.clear(screen.getByLabelText(/^Pay up to/));
    await userEvent.type(screen.getByLabelText(/^Pay up to/), '15000');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/employers/jobs/j1', expect.objectContaining({ title: 'Cook', salary_max: 15000 })));
    await waitFor(() => expect(success).toHaveBeenCalledWith('Your job is live.'));
  });

  it('says the job is being checked when the edit sent a live job back to review', async () => {
    const success = vi.spyOn(toast, 'success');
    vi.mocked(api.put).mockResolvedValueOnce({ data: { success: true, data: { message: 'Job updated', status: 'draft' } } });
    renderEdit();
    await screen.findByLabelText(/^Job title/);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith(expect.stringContaining('We are checking your job')));
  });

  it('fetches the one job directly, never the paged list (CONTRACTS A38)', async () => {
    renderEdit();
    expect(await screen.findByLabelText(/^Job title/)).toHaveValue('Cook');
    const urls = vi.mocked(api.get).mock.calls.map(([url]) => url);
    expect(urls).toContain('/api/employers/jobs/j1');
    expect(urls).not.toContain('/api/employers/jobs');
  });

  it('says the job cannot be edited when it is gone or another employer’s', async () => {
    vi.mocked(api.get).mockImplementation(() => Promise.reject(rejection(404, { success: false, error: 'Job not found', code: 'NOT_FOUND' })));
    renderWithProviders(
      <Routes>
        <Route path="/employer/jobs/:jobId/edit" element={<PostJob />} />
      </Routes>,
      { route: '/employer/jobs/j1/edit' }
    );
    expect(await screen.findByText("This job can't be edited")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
  });

  it('does not open a filled or closed job for editing', async () => {
    renderEdit({ ...JOB, status: 'filled' });
    expect(await screen.findByText("This job can't be edited")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });
});
