import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BanUserDialog } from '../components/BanUserDialog';
import { useAdminActions } from '../useAdminActions';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';

vi.mock('../../../services/api', () => ({ api: { put: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const Harness = () => {
  const actions = useAdminActions();
  return <BanUserDialog open busy={false} onClose={() => undefined} onConfirm={(reason) => actions.setBanned('u1', true, reason)} />;
};

describe('ban dialog', () => {
  it('sends the optional reason with the ban', async () => {
    vi.mocked(api.put).mockResolvedValue({ data: { data: {} } });
    renderWithProviders(<Harness />);
    await userEvent.type(screen.getByLabelText('Reason (optional)'), 'Fake documents');
    await userEvent.click(screen.getByRole('button', { name: 'Ban' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/users/u1/ban', { reason: 'Fake documents' }));
  });

  it('bans without a reason when none is typed', async () => {
    vi.mocked(api.put).mockClear();
    vi.mocked(api.put).mockResolvedValue({ data: { data: {} } });
    renderWithProviders(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Ban' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/users/u1/ban', undefined));
  });
});
