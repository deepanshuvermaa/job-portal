import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { DeleteUserDialog } from './DeleteUserDialog';

vi.mock('../../../services/api', () => ({ api: { delete: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

describe('DeleteUserDialog', () => {
  it('uses one verb for the question and the button, and sends the reason', async () => {
    vi.mocked(api.delete).mockResolvedValue({ data: { data: {} } });
    renderWithProviders(<DeleteUserDialog target={{ userId: 'u1', name: 'Raju' }} onClose={() => undefined} />);
    expect(screen.getByRole('dialog', { name: "Delete Raju's account?" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Type DELETE to confirm/), 'delete');
    await userEvent.type(screen.getByLabelText('Reason (optional)'), 'Duplicate account');
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/admin/users/u1', { data: { confirm: 'u1', reason: 'Duplicate account' } }));
  });
});
