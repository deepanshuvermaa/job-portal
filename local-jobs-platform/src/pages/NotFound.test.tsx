import { afterEach, describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../test/render';
import { NotFound } from './NotFound';
import { useAuthStore } from '../store/authStore';
import { useAppStore } from '../store/appStore';

afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

describe('NotFound', () => {
  it('sends a signed-in user to their own home', () => {
    useAuthStore.setState({ isAuthenticated: true, user: { id: 'e', phone: '', role: 'employer', name: '', verificationStatus: 'approved', createdAt: '', updatedAt: '' } });
    renderWithProviders(<NotFound />, { route: '/nowhere' });
    expect(screen.getByRole('link', { name: 'Go to my home' })).toHaveAttribute('href', '/employer/dashboard');
  });

  it('offers home and jobs to visitors, in Hindi too', () => {
    useAppStore.setState({ language: 'hi' });
    renderWithProviders(<NotFound />, { route: '/nowhere' });
    expect(screen.getByRole('heading', { name: 'पेज नहीं मिला' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'होम पेज पर जाएँ' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'नौकरी ढूँढें' })).toHaveAttribute('href', '/jobs');
  });
});
