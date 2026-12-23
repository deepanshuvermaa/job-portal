import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { PublicJobsPage } from '../../../pages/PublicJobsPage';
import { mockWorkerApi, recentJob } from './fixtures';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const LoginProbe = () => {
  const { search } = useLocation();
  return <p>Login {search}</p>;
};

describe('PublicJobsPage', () => {
  it('searches with the filters in the link, links each job to its page and sends a guest to log in before applying', async () => {
    mockWorkerApi({ jobs: [recentJob] });
    renderWithProviders(
      <Routes>
        <Route path="/jobs" element={<PublicJobsPage />} />
        <Route path="/auth/phone" element={<LoginProbe />} />
      </Routes>,
      { route: '/jobs?keyword=rider&city=Indore' }
    );

    // The title opens the job's public page, readable without signing in. Wait on the text, then check the role once:
    // polling ByRole over the header and footer links is slow enough to miss the default wait under a full run.
    await screen.findByText('Delivery rider');
    expect(screen.getByRole('link', { name: 'Delivery rider' })).toHaveAttribute('href', '/job/delivery-rider-indore-job-1');
    expect(api.get).toHaveBeenCalledWith('/api/public/jobs', { params: expect.objectContaining({ keyword: 'rider', city: 'Indore' }) });

    await userEvent.click(screen.getByRole('link', { name: 'Apply now' }));
    expect(await screen.findByText(`Login ?intent=worker&next=${encodeURIComponent('/worker/jobs/job-1')}`)).toBeInTheDocument();
  });
});
