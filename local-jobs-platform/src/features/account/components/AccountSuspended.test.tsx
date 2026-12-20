import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAppStore } from '../../../store/appStore';
import { useAuthStore } from '../../../store/authStore';
import { renderWithProviders } from '../../../test/render';
import { loadDictionary } from '../../../utils/translations';

const support = vi.hoisted(() => ({ phone: null as string | null, email: null as string | null }));
vi.mock('../../../config/support', () => ({ SUPPORT: support }));

import { AccountSuspended } from './AccountSuspended';

const assign = vi.fn();

beforeEach(async () => {
  await Promise.all([loadDictionary('en'), loadDictionary('hi')]);
  support.phone = null;
  support.email = null;
  assign.mockClear();
  vi.stubGlobal('location', { ...window.location, assign });
  useAppStore.setState({ language: 'en' });
  useAuthStore.setState({ token: 't', refreshToken: 'r', user: { id: 'u' } as never, isAuthenticated: true, suspended: true });
});

describe('AccountSuspended (W-09)', () => {
  it('shows the support contact it was configured with, and a log out button, with no retry', () => {
    support.phone = '1800123456';
    support.email = 'help@localjobs.example';
    renderWithProviders(<AccountSuspended />);
    expect(screen.getByRole('heading', { name: 'Your account is on hold' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /1800123456/ })).toHaveAttribute('href', 'tel:1800123456');
    expect(screen.getByRole('link', { name: /help@localjobs.example/ })).toHaveAttribute('href', 'mailto:help@localjobs.example');
    expect(screen.queryByRole('button', { name: /try again|retry/i })).not.toBeInTheDocument();
  });

  it('shows the help text without a contact when none is configured', () => {
    renderWithProviders(<AccountSuspended />);
    expect(screen.getByText(/contact support/i)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('QW-11: with no contact configured, offers a way out to the contact page instead of a dead end', async () => {
    renderWithProviders(<AccountSuspended />);
    await userEvent.click(screen.getByRole('button', { name: 'Log out and see how to contact us' }));
    expect(useAuthStore.getState()).toMatchObject({ token: null, suspended: false });
    expect(assign).toHaveBeenCalledWith(expect.stringMatching(/\/contact$/));
  });

  it('QW-11: hides that fallback once a real contact is configured', () => {
    support.phone = '1800123456';
    renderWithProviders(<AccountSuspended />);
    expect(screen.queryByRole('button', { name: /see how to contact us/ })).not.toBeInTheDocument();
  });

  it('logs out and leaves the app', async () => {
    renderWithProviders(<AccountSuspended />);
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(useAuthStore.getState()).toMatchObject({ token: null, suspended: false });
    expect(assign).toHaveBeenCalled();
  });

  it('speaks Hindi when the app is in Hindi', () => {
    useAppStore.setState({ language: 'hi' });
    renderWithProviders(<AccountSuspended />);
    expect(screen.getByRole('heading', { name: 'आपका अकाउंट रोका गया है' })).toBeInTheDocument();
  });
});
