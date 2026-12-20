import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminLogin } from '../../../pages/AdminLogin';
import * as firebase from '../../../services/firebase-auth';
import { useAuthStore } from '../../../store/authStore';
import * as api from '../api';
import { makeUser, renderAt, resetAuthStore } from '../test/render';

vi.mock('../../../services/firebase-auth', () => ({
  preloadFirebaseAuth: vi.fn(),
  sendOtp: vi.fn(),
  confirmOtp: vi.fn(),
  getFreshIdToken: vi.fn(),
  signOutFirebase: vi.fn(),
  resetOtpSession: vi.fn(),
}));

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  verifyFirebaseLogin: vi.fn(),
}));

const verify = vi.mocked(api.verifyFirebaseLogin);

async function loginWithOtp() {
  const user = userEvent.setup();
  renderAt(<AdminLogin />, { route: '/admin/login' });
  await user.type(screen.getByLabelText('Mobile number'), '9876543210{Enter}');
  await user.type(await screen.findByLabelText('6-digit OTP'), '123456');
}

beforeEach(() => {
  resetAuthStore();
  vi.mocked(firebase.sendOtp).mockResolvedValue(undefined);
  vi.mocked(firebase.confirmOtp).mockResolvedValue('firebase-id-token');
});

describe('admin OTP login', () => {
  it('has no password field, intent chips or consent footer', () => {
    renderAt(<AdminLogin />, { route: '/admin/login' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Admin login');
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'I want a job' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('logs an admin in', async () => {
    verify.mockResolvedValue({ isNewUser: false, user: makeUser('admin'), tokens: { accessToken: 'a', refreshToken: 'r' } });
    await loginWithOtp();
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/admin/dashboard'));
    expect(useAuthStore.getState().user?.role).toBe('admin');
  });

  it.each([
    ['a worker', { isNewUser: false, user: makeUser('worker'), tokens: { accessToken: 'a', refreshToken: 'r' } }],
    ['an employer', { isNewUser: false, user: makeUser('employer'), tokens: { accessToken: 'a', refreshToken: 'r' } }],
    ['an unknown number', { isNewUser: true, phone: '9876543210' }],
  ])('refuses %s and discards its tokens', async (_label, result) => {
    verify.mockResolvedValue(result);
    await loginWithOtp();
    expect(await screen.findByRole('alert')).toHaveTextContent('This number is not an admin account');
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, token: null });
    expect(screen.getByTestId('location')).toHaveTextContent('/admin/login');
    expect(firebase.signOutFirebase).toHaveBeenCalled();
  });

  it('refuses in Hindi too', async () => {
    verify.mockResolvedValue({ isNewUser: false, user: makeUser('worker'), tokens: { accessToken: 'a', refreshToken: 'r' } });
    const user = userEvent.setup();
    renderAt(<AdminLogin />, { route: '/admin/login', lang: 'hi' });
    await user.type(screen.getByLabelText('मोबाइल नंबर'), '9876543210{Enter}');
    await user.type(await screen.findByLabelText('6 अंकों का OTP'), '123456');
    expect(await screen.findByRole('alert')).toHaveTextContent('यह नंबर एडमिन अकाउंट नहीं है');
  });
});
