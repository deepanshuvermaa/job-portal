import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmployerSignup } from '../../../pages/EmployerSignup';
import { RoleSelection } from '../../../pages/RoleSelection';
import { WorkerSignup } from '../../../pages/WorkerSignup';
import * as firebase from '../../../services/firebase-auth';
import { useAuthStore } from '../../../store/authStore';
import * as api from '../api';
import { readOnboarding, updateOnboarding } from '../session';
import { backendError, makeUser, renderAt, resetAuthStore } from '../test/render';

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
  registerWorker: vi.fn(),
  registerEmployer: vi.fn(),
  useOpenJobsCount: () => ({ data: null }),
}));

const location = () => screen.getByTestId('location').textContent;

beforeEach(() => {
  resetAuthStore();
  vi.mocked(firebase.getFreshIdToken).mockResolvedValue('fresh-token');
});

describe('role step', () => {
  it('sends a visitor with no pending signup back to the phone step, keeping next', () => {
    updateOnboarding({ next: '/worker/jobs' });
    renderAt(<RoleSelection />, { route: '/auth/role-select' });
    expect(location()).toBe('/auth/phone?next=%2Fworker%2Fjobs');
  });

  it('records the choice and opens that quick profile', async () => {
    const user = userEvent.setup();
    updateOnboarding({ phone: '9876543210' });
    renderAt(<RoleSelection />, { route: '/auth/role-select' });
    expect(screen.getByText(/Signing up with/)).toHaveTextContent('+91 98765 43210');
    await user.click(screen.getByRole('button', { name: /I want to hire/ }));
    expect(location()).toBe('/employer/signup');
    expect(readOnboarding().intent).toBe('employer');
  });

  it('"Not you?" drops the pending signup and the Firebase session', async () => {
    const user = userEvent.setup();
    updateOnboarding({ phone: '9876543210', next: '/worker/jobs' });
    renderAt(<RoleSelection />, { route: '/auth/role-select' });
    await user.click(screen.getByRole('button', { name: 'Not you? Use another number' }));
    expect(location()).toBe('/auth/phone?next=%2Fworker%2Fjobs');
    expect(readOnboarding()).toEqual({});
    expect(firebase.signOutFirebase).toHaveBeenCalled();
  });
});

describe('worker quick profile', () => {
  beforeEach(() => {
    updateOnboarding({ phone: '9876543210', intent: 'worker', next: '/worker/jobs/9', whatsappOptIn: true });
  });

  it('requires a name and a city before calling the API', async () => {
    const user = userEvent.setup();
    renderAt(<WorkerSignup />, { route: '/worker/signup' });
    await user.click(screen.getByRole('button', { name: 'Start finding jobs' }));
    expect(await screen.findByText('Enter your name (at least 2 letters)')).toBeInTheDocument();
    expect(screen.getByText('Enter your city')).toBeInTheDocument();
    expect(screen.getByLabelText('Your name')).toHaveFocus();
    expect(api.registerWorker).not.toHaveBeenCalled();
  });

  it('registers with a fresh Firebase token and the consent record, then goes to next', async () => {
    const user = userEvent.setup();
    vi.mocked(api.registerWorker).mockResolvedValue({
      user: makeUser('worker'),
      tokens: { accessToken: 'acc', refreshToken: 'ref' },
    });
    renderAt(<WorkerSignup />, { route: '/worker/signup' });
    await user.type(screen.getByLabelText('Your name'), '  Ramesh Kumar ');
    await user.type(screen.getByLabelText('Your city'), 'Indore');
    await user.click(screen.getByRole('button', { name: 'Driver' }));
    await user.click(screen.getByRole('button', { name: 'Cook' }));
    await user.click(screen.getByRole('button', { name: 'Start finding jobs' }));

    await waitFor(() => expect(location()).toBe('/worker/jobs/9'));
    expect(firebase.getFreshIdToken).toHaveBeenCalled();
    expect(api.registerWorker).toHaveBeenCalledWith({
      firebaseToken: 'fresh-token',
      full_name: 'Ramesh Kumar',
      city: 'Indore',
      skills: ['driver', 'cook'],
      preferred_locations: ['Indore'],
      terms_accepted: true,
      terms_version: '2026-12-draft',
      whatsapp_opt_in: true,
    });
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, token: 'acc' });
    expect(readOnboarding()).toEqual({});
  });

  it('allows at most three skills, says so up front, and explains a fourth tap instead of ignoring it', async () => {
    const user = userEvent.setup();
    renderAt(<WorkerSignup />, { route: '/worker/signup' });
    expect(screen.getByText('Choose up to 3')).toBeInTheDocument();
    for (const name of ['Driver', 'Cook', 'Helper']) await user.click(screen.getByRole('button', { name }));
    const fourth = screen.getByRole('button', { name: 'Delivery' });
    expect(fourth).toBeEnabled();
    await user.click(fourth);
    expect(fourth).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('alert')).toHaveTextContent('You can choose only 3. Tap one you picked to remove it first.');
    await user.click(screen.getByRole('button', { name: 'Driver' }));
    expect(screen.getByText('Choose up to 3')).toBeInTheDocument();
    await user.click(fourth);
    expect(fourth).toHaveAttribute('aria-pressed', 'true');
  });

  it('asks the user to start again when the Firebase session is gone', async () => {
    const user = userEvent.setup();
    vi.mocked(firebase.getFreshIdToken).mockResolvedValue(null);
    renderAt(<WorkerSignup />, { route: '/worker/signup' });
    await user.type(screen.getByLabelText('Your name'), 'Ramesh');
    await user.type(screen.getByLabelText('Your city'), 'Indore');
    await user.click(screen.getByRole('button', { name: 'Start finding jobs' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your login has timed out. Enter your number again');
    expect(api.registerWorker).not.toHaveBeenCalled();
  });

  it('maps a backend validation error to a translated message', async () => {
    const user = userEvent.setup();
    vi.mocked(api.registerWorker).mockRejectedValue(backendError(400, 'VALIDATION_ERROR'));
    renderAt(<WorkerSignup />, { route: '/worker/signup', lang: 'hi' });
    await user.type(screen.getByLabelText('आपका नाम'), 'रमेश');
    await user.type(screen.getByLabelText('आपका शहर'), 'इंदौर');
    await user.click(screen.getByRole('button', { name: 'नौकरी ढूँढना शुरू करें' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('कुछ जानकारी सही नहीं है। जाँचकर दोबारा कोशिश करें');
  });

  it('can switch to hiring', async () => {
    const user = userEvent.setup();
    renderAt(<WorkerSignup />, { route: '/worker/signup' });
    await user.click(screen.getByRole('button', { name: 'Want to hire instead?' }));
    expect(location()).toBe('/employer/signup');
    expect(readOnboarding().intent).toBe('employer');
  });

  it('redirects to the phone step without a pending signup', () => {
    window.sessionStorage.clear();
    renderAt(<WorkerSignup />, { route: '/worker/signup' });
    expect(location()).toBe('/auth/phone');
  });
});

describe('employer quick profile', () => {
  beforeEach(() => {
    updateOnboarding({ phone: '9876543210', intent: 'employer' });
    vi.mocked(api.registerEmployer).mockResolvedValue({
      user: makeUser('employer'),
      tokens: { accessToken: 'acc', refreshToken: 'ref' },
    });
  });

  it('registers with the business type mapped to the DB values and lands on the dashboard (no verification wall)', async () => {
    const user = userEvent.setup();
    renderAt(<EmployerSignup />, { route: '/employer/signup' });
    await user.type(screen.getByLabelText('Shop or company name'), 'Sharma General Store');
    await user.type(screen.getByLabelText('City'), 'Kanpur');
    await user.click(screen.getByRole('button', { name: 'Shop / Kirana' }));
    await user.click(screen.getByRole('button', { name: 'Start hiring' }));

    await waitFor(() => expect(location()).toBe('/employer/dashboard'));
    expect(api.registerEmployer).toHaveBeenCalledWith({
      firebaseToken: 'fresh-token',
      business_name: 'Sharma General Store',
      city: 'Kanpur',
      business_type: 'company',
      industry: 'shop',
      terms_accepted: true,
      terms_version: '2026-12-draft',
      whatsapp_opt_in: false,
    });
  });

  it('sends no business type when none is picked', async () => {
    const user = userEvent.setup();
    renderAt(<EmployerSignup />, { route: '/employer/signup' });
    await user.type(screen.getByLabelText('Shop or company name'), 'Sharma Store');
    await user.type(screen.getByLabelText('City'), 'Kanpur');
    await user.click(screen.getByRole('button', { name: 'Start hiring' }));
    await waitFor(() => expect(api.registerEmployer).toHaveBeenCalled());
    expect(vi.mocked(api.registerEmployer).mock.calls[0][0]).not.toHaveProperty('business_type');
  });

  it('stops typing at 150 characters and counts down near the limit (E-17)', async () => {
    const user = userEvent.setup();
    renderAt(<EmployerSignup />, { route: '/employer/signup' });
    const name = screen.getByLabelText('Shop or company name');
    expect(name).toHaveAttribute('maxlength', '150');
    expect(screen.queryByText(/characters left/)).not.toBeInTheDocument();
    await user.click(name);
    await user.paste('A'.repeat(140));
    expect(screen.getByText('10 characters left')).toBeInTheDocument();
  });
});
