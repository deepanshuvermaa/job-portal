import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { ReportJob } from '../../../pages/ReportJob';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

function renderReportJob() {
  renderWithProviders(
    <Routes>
      <Route path="/report/job/:jobId" element={<ReportJob />} />
    </Routes>,
    { route: '/report/job/job-9' }
  );
}

describe('Report a job', () => {
  beforeEach(() => vi.mocked(api.post).mockReset());

  it('keeps Send enabled and explains what is missing instead of posting', async () => {
    const before = vi.mocked(api.post).mock.calls.length;
    renderReportJob();
    const send = screen.getByRole('button', { name: 'Send report' });
    expect(send).toBeEnabled();
    await userEvent.click(send);
    expect(screen.getByText('Choose what the problem is.')).toBeInTheDocument();
    expect(screen.getByText('Write a few words about what happened.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Asked for money / fraud' })).toHaveFocus();
    expect(vi.mocked(api.post).mock.calls.length).toBe(before);
  });

  it('sends the job id, reason and details, then offers next steps', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: { id: 'r1' } } });
    renderReportJob();
    await userEvent.click(screen.getByRole('button', { name: 'Asked for money / fraud' }));
    await userEvent.type(screen.getByLabelText(/Tell us more/), '  They asked for ₹500 registration fee  ');
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));

    expect(await screen.findByText('Report sent')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith('/api/reports', {
      reported_job_id: 'job-9',
      reason: 'fraud',
      description: 'They asked for ₹500 registration fee',
    });
    expect(screen.getByRole('link', { name: 'See my reports' })).toHaveAttribute('href', '/reports');
  });

  it('offers only reasons that fit a job', () => {
    renderReportJob();
    expect(screen.queryByRole('button', { name: 'Fake profile' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Spam or fake job' })).toBeInTheDocument();
  });

  it('asks for at least 10 characters before sending', async () => {
    renderReportJob();
    await userEvent.click(screen.getByRole('button', { name: 'Asked for money / fraud' }));
    await userEvent.type(screen.getByLabelText(/Tell us more/), 'ab');
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(screen.getByText('Write a little more, at least 10 characters.')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('says so when the same report was already sent', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: { id: 'r1', already_reported: true } } });
    renderReportJob();
    await userEvent.click(screen.getByRole('button', { name: 'Asked for money / fraud' }));
    await userEvent.type(screen.getByLabelText(/Tell us more/), 'They asked for a fee');
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('You already reported this')).toBeInTheDocument();
  });
});
