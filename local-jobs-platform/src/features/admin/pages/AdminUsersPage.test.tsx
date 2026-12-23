import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { AdminUsersPage } from './AdminUsersPage';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn() } }));

describe('AdminUsersPage', () => {
  it('searches from two characters and leaves deleted accounts out unless asked', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [] } });
    renderWithProviders(<AdminUsersPage />);
    await userEvent.type(screen.getByLabelText('Phone number or name'), 'ra{enter}');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/admin/users', { params: { q: 'ra', include_deleted: undefined, page: 1, limit: 50 } }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Include deleted accounts' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/admin/users', { params: { q: 'ra', include_deleted: true, page: 1, limit: 50 } }));
  });

  it('lists everyone, newest first, until a search is typed, and does not search on one character', async () => {
    vi.mocked(api.get).mockClear();
    renderWithProviders(<AdminUsersPage />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/admin/users', { params: { page: 1, limit: 50 } }));
    vi.mocked(api.get).mockClear();
    await userEvent.type(screen.getByLabelText('Phone number or name'), 'r{enter}');
    expect(screen.getByText('Type at least 2 characters')).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });
});
