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
  it('searches with the filters in the link and sends a guest to log in before applying', async () => {
    mockWorkerApi({ jobs: [recentJob] });
    renderWithProviders(
      <Routes>
        <Route path="/jobs" element={<PublicJobsPage />} />
        <Route path="/auth/phone" element={<LoginProbe />} />
      </Routes>,
      { route: '/jobs?keyword=rider&city=Indore' }
    );

    expect(await screen.findByRole('link', { name: 'Delivery rider' })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/public/jobs', { params: expect.objectContaining({ keyword: 'rider', city: 'Indore' }) });

    await userEvent.click(screen.getByRole('link', { name: 'Apply' }));
    expect(await screen.findByText(`Login ?next=${encodeURIComponent('/worker/jobs/job-1')}`)).toBeInTheDocument();
  });
});
