import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BottomNav } from './BottomNav';
import { useAuthStore } from '../store/authStore';
import type { UserRole } from '../types';

function renderAt(path: string, role: UserRole | null) {
  useAuthStore.setState({
    isAuthenticated: role !== null,
    user: role ? { id: 'u', phone: '', role, name: '', verificationStatus: 'approved', createdAt: '', updatedAt: '' } : null,
  });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <BottomNav />
    </MemoryRouter>
  );
}

afterEach(() => useAuthStore.setState({ isAuthenticated: false, user: null }));

describe('BottomNav', () => {
  it('gives workers Jobs, Applied, Saved, Alerts and Profile and marks the current tab', () => {
    renderAt('/worker/jobs/abc', 'worker');
    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Jobs', 'Applied', 'Saved', 'Alerts', 'Profile']);
    expect(within(nav).getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Saved' })).not.toHaveAttribute('aria-current');
  });

  it('gives employers Home, Jobs, Applicants, Find workers and Account', () => {
    renderAt('/employer/interviews', 'employer');
    const links = within(screen.getByRole('navigation')).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Home', 'Jobs', 'Applicants', 'Find workers', 'Account']);
    expect(screen.getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page');
  });

  it('uses labels of at least 12px', () => {
    renderAt('/worker/jobs', 'worker');
    for (const label of screen.getAllByText(/Jobs|Applied|Saved|Alerts|Profile/)) {
      expect(label.className).toMatch(/\btext-xs\b|\btext-sm\b|\btext-base\b/);
    }
  });

  it.each(['/', '/jobs', '/auth/phone', '/no-such-page', '/terms'])('is hidden on %s', (path) => {
    renderAt(path, 'worker');
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('is hidden for admins, who get the admin top nav instead', () => {
    renderAt('/admin/dashboard', 'admin');
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});
