import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { SavedJobs } from '../../../pages/SavedJobs';
import { mockWorkerApi, recentJob } from './fixtures';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const saved = (id: string, status: string) => ({
  id: `saved-${id}`,
  job_id: `job-${id}`,
  created_at: new Date().toISOString(),
  job: { ...recentJob, id: `job-${id}`, title: `Job ${id}`, status },
});

describe('SavedJobs', () => {
  it('shows a closed saved job’s state and a way to remove it', async () => {
    mockWorkerApi({ saved: [saved('1', 'filled'), saved('2', 'open')] });
    vi.mocked(api.delete).mockResolvedValue({ data: { success: true, data: null } });
    renderWithProviders(<SavedJobs />, { route: '/worker/saved' });
    expect(await screen.findByText('Filled')).toBeInTheDocument();
    expect(screen.getByText('No longer open. Remove it from your saved jobs.')).toBeInTheDocument();
    const remove = screen.getAllByRole('button', { name: 'Remove from saved' });
    expect(remove).toHaveLength(2);
    await userEvent.click(remove[0]);
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/workers/jobs/job-1/save'));
  });
});
