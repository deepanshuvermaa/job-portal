import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { ProtectedRoute } from '../../../components/ProtectedRoute';
import { LocationProbe } from '../test/LocationProbe';
import { makeUser, resetAuthStore } from '../test/render';

function renderProtected(route: string, role?: 'worker' | 'employer' | 'admin') {
  render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route element={<ProtectedRoute role={role} />}>
          <Route path="/worker/jobs/:id" element={<p>job page</p>} />
        </Route>
        <Route path="*" element={null} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>
  );
}

beforeEach(() => resetAuthStore());

describe('ProtectedRoute', () => {
  it('sends a signed-out visitor to /auth/phone with the encoded path and query as next', () => {
    renderProtected('/worker/jobs/42?ref=wa&utm=x', 'worker');
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/auth/phone?next=${encodeURIComponent('/worker/jobs/42?ref=wa&utm=x')}`
    );
  });

  it('sends a signed-out admin to the admin login with the page to return to (A-17)', () => {
    renderProtected('/worker/jobs/42?tab=a', 'admin');
    expect(screen.getByTestId('location')).toHaveTextContent(`/admin/login?next=${encodeURIComponent('/worker/jobs/42?tab=a')}`);
  });

  it('shows a neutral skeleton (not a spinner) while the session restores', () => {
    resetAuthStore({ token: 'persisted', user: null });
    renderProtected('/worker/jobs/42', 'worker');
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(document.querySelector('.animate-spin')).toBeNull();
  });

  it('sends a user with the wrong role to their own dashboard', () => {
    resetAuthStore({ user: makeUser('employer'), token: 't', isAuthenticated: true });
    renderProtected('/worker/jobs/42', 'worker');
    expect(screen.getByTestId('location')).toHaveTextContent('/employer/dashboard');
  });

  it('renders the page for the right role', () => {
    resetAuthStore({ user: makeUser('worker'), token: 't', isAuthenticated: true });
    renderProtected('/worker/jobs/42', 'worker');
    expect(screen.getByText('job page')).toBeInTheDocument();
  });
});
