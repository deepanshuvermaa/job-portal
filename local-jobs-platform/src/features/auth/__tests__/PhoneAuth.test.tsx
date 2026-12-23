import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import { PhoneAuth } from '../../../pages/PhoneAuth';
import * as firebase from '../../../services/firebase-auth';
import { useAuthStore } from '../../../store/authStore';
import * as api from '../api';
import { setAnalyticsSink } from '../analytics';
import { readOnboarding } from '../session';
import { backendError, firebaseError, makeUser, renderAt, resetAuthStore } from '../test/render';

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
  passwordLogin: vi.fn(),
  chooseOwnPassword: vi.fn(),
  useOpenJobsCount: () => ({ data: null }),
}));

const sendOtp = vi.mocked(firebase.sendOtp);
const confirmOtp = vi.mocked(firebase.confirmOtp);
const verify = vi.mocked(api.verifyFirebaseLogin);

const location = () => screen.getByTestId('location').textContent;
const phoneInput = () => screen.getByLabelText('Mobile number');
const getOtpButton = () => screen.getByRole('button', { name: /get otp/i });

function renderPhone(route = '/auth/phone', lang: 'en' | 'hi' = 'en') {
  return renderAt(<PhoneAuth />, { route, path: '/auth/phone', lang });
}

async function reachOtpStep(user: ReturnType<typeof userEvent.setup>) {
  await user.type(phoneInput(), '9876543210');
  await user.click(getOtpButton());
  return screen.findByLabelText('6-digit OTP');
}

beforeEach(() => {
  resetAuthStore();
  sendOtp.mockResolvedValue(undefined);
  confirmOtp.mockResolvedValue('firebase-id-token');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('phone step', () => {
  it('formats the number as typed and never disables Get OTP', async () => {
    const user = userEvent.setup();
    renderPhone();
    expect(getOtpButton()).toBeEnabled();

    await user.type(phoneInput(), '98765');
    expect(phoneInput()).toHaveValue('98765');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(getOtpButton()).toBeEnabled();

    await user.type(phoneInput(), '43210');
    expect(phoneInput()).toHaveValue('98765 43210');
  });

  it('Get OTP with an empty number shows the error and focuses the field', async () => {
    const user = userEvent.setup();
    renderPhone();
    await user.click(getOtpButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid 10-digit mobile number');
    expect(phoneInput()).toHaveFocus();
    expect(sendOtp).not.toHaveBeenCalled();
  });

  it('flags an impossible number and links the error with aria-describedby', async () => {
    const user = userEvent.setup();
    renderPhone();
    await user.type(phoneInput(), '5');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Enter a valid 10-digit mobile number');
    expect(phoneInput()).toHaveAttribute('aria-invalid', 'true');
    expect(phoneInput().getAttribute('aria-describedby')).toBe(alert.id);
  });

  it('submits on Enter', async () => {
    const user = userEvent.setup();
    renderPhone();
    await user.type(phoneInput(), '9876543210{Enter}');
    await waitFor(() => expect(sendOtp).toHaveBeenCalledWith('9876543210', 'recaptcha-container', 'en'));
    expect(await screen.findByText(/Sent by SMS to/)).toHaveTextContent('+91 98765 43210');
  });

  it('does not submit an incomplete number on Enter; explains why instead', async () => {
    const user = userEvent.setup();
    renderPhone();
    await user.type(phoneInput(), '98765{Enter}');
    expect(sendOtp).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid 10-digit mobile number');
    expect(phoneInput()).toHaveFocus();
  });

  it('shows the WhatsApp opt-in unchecked, plus Terms and Privacy links', () => {
    renderPhone();
    expect(screen.getByRole('checkbox', { name: /whatsapp/i })).not.toBeChecked();
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
  });

  it('shows the suspended message above the form for ?reason=suspended, with a way to reach us (CONTRACTS §6 A8)', () => {
    renderPhone('/auth/phone?reason=suspended');
    expect(screen.getByRole('alert')).toHaveTextContent('Your account is on hold. You cannot use LocalJobs right now.');
    expect(screen.getByRole('link', { name: 'Contact us for help' })).toHaveAttribute('href', '/contact');
  });

  it('offers the contact link when the sign-in itself is refused as suspended', async () => {
    const user = userEvent.setup();
    verify.mockRejectedValue(backendError(403, 'ACCOUNT_SUSPENDED'));
    renderPhone();
    expect(screen.queryByRole('link', { name: 'Contact us for help' })).not.toBeInTheDocument();
    await user.type(await reachOtpStep(user), '123456');
    expect(await screen.findByRole('link', { name: 'Contact us for help' })).toHaveAttribute('href', '/contact');
  });

  it('shows the suspended message in Hindi too', () => {
    renderPhone('/auth/phone?reason=suspended', 'hi');
    expect(screen.getByRole('alert')).toHaveTextContent('आपका अकाउंट रोका गया है। अभी आप LocalJobs इस्तेमाल नहीं कर सकते।');
    expect(screen.getByRole('link', { name: 'मदद के लिए हमसे संपर्क करें' })).toHaveAttribute('href', '/contact');
  });

  it('maps a send failure to a friendly message, never the raw Firebase text', async () => {
    const user = userEvent.setup();
    sendOtp.mockRejectedValue(firebaseError('auth/too-many-requests'));
    renderPhone();
    await user.type(phoneInput(), '9876543210{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Please try after some time');
    expect(screen.queryByText(/Firebase: Error/)).not.toBeInTheDocument();
  });

  it('suggests support after two failed sends', async () => {
    const user = userEvent.setup();
    sendOtp.mockRejectedValue(firebaseError('auth/network-request-failed'));
    renderPhone();
    await user.type(phoneInput(), '9876543210{Enter}');
    await screen.findByText('No internet. Check your connection');
    expect(screen.queryByText(/Having trouble/)).not.toBeInTheDocument();
    await user.click(getOtpButton());
    expect(await screen.findByText(/Having trouble\? Try again later or contact support/)).toBeInTheDocument();
  });

  it('switches language with the toggle', async () => {
    const user = userEvent.setup();
    renderPhone('/auth/phone', 'hi');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('लॉगिन करें या नया अकाउंट बनाएं');
    await user.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Login or create account');
  });

  it('redirects an already signed-in user to next or their dashboard', () => {
    resetAuthStore({ user: makeUser('employer'), token: 't', isAuthenticated: true });
    renderPhone('/auth/phone?next=%2Femployer%2Fjobs');
    expect(location()).toBe('/employer/jobs');
  });
});

describe('OTP step', () => {
  it('auto-submits on the 6th digit and logs a returning user in to their dashboard', async () => {
    const user = userEvent.setup();
    verify.mockResolvedValue({
      isNewUser: false,
      user: makeUser('worker'),
      tokens: { accessToken: 'acc', refreshToken: 'ref' },
    });
    renderPhone();
    const otp = await reachOtpStep(user);
    expect(otp).toHaveFocus();
    expect(otp).toHaveAttribute('autocomplete', 'one-time-code');

    await user.type(otp, '123456');
    await waitFor(() => expect(location()).toBe('/worker/dashboard'));
    expect(confirmOtp).toHaveBeenCalledWith('123456');
    expect(verify).toHaveBeenCalledWith('firebase-id-token');
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, token: 'acc', refreshToken: 'ref' });
    expect(firebase.signOutFirebase).toHaveBeenCalled();
  });

  it('accepts a pasted code', async () => {
    const user = userEvent.setup();
    verify.mockResolvedValue({ isNewUser: false, user: makeUser('worker'), tokens: { accessToken: 'a', refreshToken: 'r' } });
    renderPhone();
    const otp = await reachOtpStep(user);
    fireEvent.change(otp, { target: { value: 'Your OTP is 654321' } });
    await waitFor(() => expect(confirmOtp).toHaveBeenCalledWith('654321'));
  });

  it('returns a user to ?next', async () => {
    const user = userEvent.setup();
    verify.mockResolvedValue({ isNewUser: false, user: makeUser('worker'), tokens: { accessToken: 'a', refreshToken: 'r' } });
    renderPhone('/auth/phone?next=%2Fworker%2Fjobs%2F42%3Fref%3Dshare');
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/worker/jobs/42?ref=share'));
  });

  it('says so when a worker number is used on the "I want to hire" path (E-18)', async () => {
    const user = userEvent.setup();
    const notice = vi.spyOn(toast, 'success');
    verify.mockResolvedValue({ isNewUser: false, user: makeUser('worker'), tokens: { accessToken: 'a', refreshToken: 'r' } });
    renderPhone('/auth/phone?intent=employer');
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/worker/dashboard'));
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('job-seeker account'), expect.anything());
  });

  it('welcomes back an account that was waiting to be deleted, in the chosen language (W-03)', async () => {
    const user = userEvent.setup();
    const notice = vi.spyOn(toast, 'success');
    verify.mockResolvedValue({ isNewUser: false, accountRestored: true, user: makeUser('worker'), tokens: { accessToken: 'a', refreshToken: 'r' } });
    renderPhone();
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/worker/dashboard'));
    expect(notice).toHaveBeenCalledWith('Welcome back. Your account will not be deleted.', expect.anything());
  });

  it('shows the removed-account message when an admin removed the account (A-16)', async () => {
    const user = userEvent.setup();
    verify.mockRejectedValue(backendError(403, 'ACCOUNT_DELETED'));
    renderPhone();
    await user.type(await reachOtpStep(user), '123456');
    expect(await screen.findByRole('alert')).toHaveTextContent('This account was removed. If you think this is a mistake, contact us.');
    expect(screen.getByRole('link', { name: 'Contact us for help' })).toHaveAttribute('href', '/contact');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('stays quiet when the number matches the chosen path', async () => {
    const user = userEvent.setup();
    const notice = vi.spyOn(toast, 'success');
    verify.mockResolvedValue({ isNewUser: false, user: makeUser('employer'), tokens: { accessToken: 'a', refreshToken: 'r' } });
    renderPhone('/auth/phone?intent=employer');
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/employer/dashboard'));
    expect(notice).not.toHaveBeenCalled();
  });

  it('honours the legacy ?redirect alias from the landing page', async () => {
    const user = userEvent.setup();
    verify.mockResolvedValue({ isNewUser: false, user: makeUser('employer'), tokens: { accessToken: 'a', refreshToken: 'r' } });
    renderPhone('/auth/phone?redirect=/employer/browse-workers');
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/employer/browse-workers'));
  });

  it('ignores an off-site ?next and uses the dashboard', async () => {
    const user = userEvent.setup();
    verify.mockResolvedValue({ isNewUser: false, user: makeUser('worker'), tokens: { accessToken: 'a', refreshToken: 'r' } });
    renderPhone('/auth/phone?next=https%3A%2F%2Fevil.example');
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/worker/dashboard'));
  });

  it('shows a wrong code inline, clears the boxes and lets the user retry', async () => {
    const user = userEvent.setup();
    // Browsers drop focus from an input that becomes disabled (it is, while verifying); jsdom doesn't.
    confirmOtp.mockImplementationOnce(async () => {
      (document.activeElement as HTMLElement | null)?.blur();
      throw firebaseError('auth/invalid-verification-code');
    });
    renderPhone();
    const otp = await reachOtpStep(user);
    await user.type(otp, '111111');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Wrong code. Check the SMS and try again');
    expect(otp).toHaveValue('');
    expect(otp).toHaveAttribute('aria-describedby', alert.id);
    await waitFor(() => expect(otp).toHaveFocus());
  });

  it('Continue with fewer than 6 digits asks for the full code and focuses the boxes', async () => {
    const user = userEvent.setup();
    renderPhone();
    const otp = await reachOtpStep(user);
    await user.type(otp, '123');
    const continueButton = screen.getByRole('button', { name: 'Continue' });
    expect(continueButton).toBeEnabled();
    await user.click(continueButton);
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the 6-digit code');
    expect(otp).toHaveFocus();
    expect(otp).toHaveValue('123');
    expect(confirmOtp).not.toHaveBeenCalled();
  });

  it('asks for the full code in Hindi too', async () => {
    const user = userEvent.setup();
    renderPhone('/auth/phone', 'hi');
    await user.type(screen.getByLabelText('मोबाइल नंबर'), '9876543210{Enter}');
    const otp = await screen.findByLabelText('6 अंकों का OTP');
    await user.type(otp, '12{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('6 अंक का कोड डालें');
  });

  it('shows the suspended-account message from the backend', async () => {
    const user = userEvent.setup();
    verify.mockRejectedValue(backendError(403, 'ACCOUNT_SUSPENDED'));
    renderPhone();
    await user.type(await reachOtpStep(user), '123456');
    expect(await screen.findByRole('alert')).toHaveTextContent('Your account is on hold. You cannot use LocalJobs right now.');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(phoneInput()).toHaveValue('98765 43210');
  });

  it('"Edit" goes back and keeps the number', async () => {
    const user = userEvent.setup();
    renderPhone();
    await reachOtpStep(user);
    await user.click(screen.getByRole('button', { name: 'Edit mobile number' }));
    expect(phoneInput()).toHaveValue('98765 43210');
    expect(phoneInput()).toHaveFocus();
  });

  it("the phone's Back button returns to the number instead of leaving the page", async () => {
    const user = userEvent.setup();
    renderPhone('/auth/phone?next=%2Fworker%2Fjobs');
    await reachOtpStep(user);
    await user.click(screen.getByTestId('history-back'));
    expect(location()).toBe('/auth/phone?next=%2Fworker%2Fjobs');
    expect(phoneInput()).toHaveValue('98765 43210');
    await user.click(getOtpButton());
    expect(await screen.findByLabelText('6-digit OTP')).toBeInTheDocument();
  });

  it('counts down 30 seconds before allowing a resend, which sends again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPhone();
    await reachOtpStep(user);
    expect(screen.getByText('Resend code in 0:30')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /resend code/i })).not.toBeInTheDocument();

    for (let i = 0; i < 29; i += 1) {
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
    }
    expect(screen.getByText('Resend code in 0:01')).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });

    await user.click(screen.getByRole('button', { name: /resend code/i }));
    await waitFor(() => expect(sendOtp).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Resend code in 0:30')).toBeInTheDocument();
  });
});

describe('new user', () => {
  beforeEach(() => {
    verify.mockResolvedValue({ isNewUser: true, phone: '9876543210' });
  });

  it('skips the role step when ?intent is known and keeps the hand-off in sessionStorage only', async () => {
    const user = userEvent.setup();
    renderPhone('/auth/phone?intent=employer&next=%2Femployer%2Fpost-job');
    expect(screen.queryByRole('button', { name: 'I want a job' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /whatsapp/i }));
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/employer/signup'));
    expect(readOnboarding()).toEqual({
      phone: '9876543210',
      intent: 'employer',
      next: '/employer/post-job',
      whatsappOptIn: true,
    });
    expect(JSON.stringify(window.localStorage)).not.toContain('firebase-id-token');
    expect(JSON.stringify(window.sessionStorage)).not.toContain('firebase-id-token');
  });

  it('uses a chip choice to skip the role step', async () => {
    const user = userEvent.setup();
    const events: string[] = [];
    setAnalyticsSink((event) => events.push(event));
    renderPhone();
    await user.click(screen.getByRole('button', { name: 'I want a job' }));
    expect(screen.getByRole('button', { name: 'I want a job' })).toHaveAttribute('aria-pressed', 'true');
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/worker/signup'));
    expect(events).toEqual(['auth_viewed', 'otp_requested', 'otp_verified', 'signup_role_selected']);
  });

  it('takes the side from a /worker/ next link, so Apply on a job goes straight to the worker form', async () => {
    const user = userEvent.setup();
    renderPhone('/auth/phone?next=%2Fworker%2Fjobs%2Fj1');
    expect(screen.getByRole('button', { name: 'I want a job' })).toHaveAttribute('aria-pressed', 'true');
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/worker/signup'));
    expect(readOnboarding()).toMatchObject({ intent: 'worker', next: '/worker/jobs/j1' });
  });

  it('takes the employer side from the landing page’s ?redirect=/employer/... link, and the chip can still change it', async () => {
    const user = userEvent.setup();
    renderPhone('/auth/phone?redirect=%2Femployer%2Fbrowse-workers');
    expect(screen.getByRole('button', { name: 'I want to hire' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'I want a job' }));
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/worker/signup'));
  });

  it('asks for a role when the intent is unknown', async () => {
    const user = userEvent.setup();
    renderPhone();
    await user.type(await reachOtpStep(user), '123456');
    await waitFor(() => expect(location()).toBe('/auth/role-select'));
  });
});

describe('password sign-in', () => {
  const passwordLogin = vi.mocked(api.passwordLogin);
  const chooseOwnPassword = vi.mocked(api.chooseOwnPassword);
  const tokens = { accessToken: 'access-1', refreshToken: 'refresh-1' };

  async function signInWithPassword(user: ReturnType<typeof userEvent.setup>, password: string) {
    await user.click(screen.getByRole('button', { name: 'Sign in with a password instead' }));
    await user.type(phoneInput(), '9876543210');
    await user.type(screen.getByLabelText('Password'), password);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
  }

  it('signs in with the number and password and goes where the person was heading; a wrong one gets one plain message', async () => {
    const user = userEvent.setup();
    passwordLogin.mockRejectedValueOnce(backendError(401, 'WRONG_PASSWORD'));
    renderPhone('/auth/phone?next=%2Fworker%2Fjobs%2Fj1');
    await signInWithPassword(user, 'not-it');
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong mobile number or password');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);

    passwordLogin.mockResolvedValueOnce({ user: makeUser('worker'), tokens, mustChangePassword: false });
    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), 'chai-stall-42');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(location()).toBe('/worker/jobs/j1'));
    expect(passwordLogin).toHaveBeenLastCalledWith('9876543210', 'chai-stall-42');
    expect(useAuthStore.getState().token).toBe('access-1');
  });

  it('makes someone given a password by our team choose their own before the session starts', async () => {
    const user = userEvent.setup();
    passwordLogin.mockResolvedValueOnce({ user: makeUser('employer'), tokens, mustChangePassword: true });
    chooseOwnPassword.mockResolvedValueOnce({ accessToken: 'access-2', refreshToken: 'refresh-2' });
    renderPhone();
    await signInWithPassword(user, 'chai-stall-42');
    expect(await screen.findByRole('heading', { name: 'Choose your own password' })).toBeInTheDocument();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);

    const fresh = screen.getByLabelText('New password');
    await user.type(fresh, 'chai-stall-42{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a different password from the one our team gave you');
    await user.clear(fresh);
    await user.type(fresh, 'pw9876543210{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Do not use your mobile number in your password');
    expect(chooseOwnPassword).not.toHaveBeenCalled();

    await user.clear(fresh);
    await user.type(fresh, 'my-own-secret{Enter}');
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access-2'));
    expect(chooseOwnPassword).toHaveBeenCalledWith('access-1', 'chai-stall-42', 'my-own-secret');
    await waitFor(() => expect(location()).toBe('/employer/dashboard'));
  });
});
