import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { AdminRoleGate } from './AdminRoleGate';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn() } }));

const renderGate = () =>
  renderWithProviders(
    <Routes>
      <Route element={<AdminRoleGate />}>
        <Route path="/admin/dashboard" element={<p>The console</p>} />
      </Route>
    </Routes>,
    { route: '/admin/dashboard' }
  );

describe('AdminRoleGate', () => {
  it('stops an admin with no role at a clear screen with a sign-out button, and never loads the console', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: { role: null, permissions: [] } } });
    renderGate();
    expect(await screen.findByText('Your admin access is not set up yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByText('The console')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
  });

  it('lets an admin with a role through', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: { role: 'support', permissions: ['dashboard.view'] } } });
    renderGate();
    expect(await screen.findByText('The console')).toBeInTheDocument();
  });
});
