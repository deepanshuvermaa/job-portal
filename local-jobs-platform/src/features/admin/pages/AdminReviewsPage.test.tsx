import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { AdminReviewsPage } from './AdminReviewsPage';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), put: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const REVIEW = { id: 'rv1', rating: 1, comment: 'Rude owner', review_type: 'worker_to_employer', created_at: '2026-12-18T10:00:00Z', hidden: false, job_title: 'Cook', reviewer_name: 'Asha', reviewee_name: 'Raju Stores' };

describe('AdminReviewsPage', () => {
  it('lists reviews and hides one after a confirmation', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [REVIEW] } });
    vi.mocked(api.put).mockResolvedValue({ data: { data: {} } });
    renderWithProviders(<AdminReviewsPage />);
    expect(await screen.findByText('Asha about Raju Stores')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Hide this review?' })).getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/reviews/rv1/hide'));
  });

  it('asks the server for hidden reviews only when that filter is chosen, and offers to show one again', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [{ ...REVIEW, hidden: true }] } });
    renderWithProviders(<AdminReviewsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Hidden' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/admin/reviews', { params: { hidden: true, page: 1, limit: 50 } }));
    expect(screen.getByRole('button', { name: 'Show again' })).toBeInTheDocument();
  });
});
