import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { JobAlerts } from '../../../pages/JobAlerts';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

describe('JobAlerts', () => {
  it('lets the worker turn alerts off and saves is_active with the fields the API reads', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { success: true, data: { is_active: true, categories: ['driver'], cities: ['Indore'], min_salary: 9000, frequency: 'daily' } },
    });
    vi.mocked(api.put).mockResolvedValue({ data: { success: true, data: {} } });
    renderWithProviders(<JobAlerts />, { route: '/worker/job-alerts' });

    const toggle = await screen.findByRole('switch', { name: 'Job alerts' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/Alerts are off/)).toBeInTheDocument();

    const save = screen.getByRole('button', { name: 'Save alerts' });
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/api/job-alerts/preferences', {
        is_active: false,
        categories: ['driver'],
        cities: ['Indore'],
        min_salary: 9000,
        frequency: 'daily',
      })
    );
  });
});
