import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PushPrompt from './PushPrompt';
import { useAuthStore } from '../../../store/authStore';
import type { UserRole } from '../../../types';

const registration = vi.hoisted(() => ({
  pushState: vi.fn(() => 'off'),
  promptDismissedRecently: vi.fn(() => false),
  dismissPrompt: vi.fn(),
  enablePush: vi.fn(async () => 'on'),
}));
const data = vi.hoisted(() => ({ applications: [] as unknown[], jobs: [] as unknown[] }));

vi.mock('../pushRegistration', () => registration);
// The hooks return a paged list (CONTRACTS A38): the prompt reads the server total.
const paged = (items: unknown[]) => ({ items, total: items.length, extra: {} });
vi.mock('../../applications/api', () => ({ useWorkerApplications: () => ({ data: paged(data.applications) }) }));
vi.mock('../../jobs/api', () => ({ useEmployerJobs: () => ({ data: paged(data.jobs) }) }));

function renderFor(role: UserRole, path: string) {
  useAuthStore.setState({
    isAuthenticated: true,
    user: { id: 'u', phone: '', role, name: '', verificationStatus: 'approved', createdAt: '', updatedAt: '' },
  });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PushPrompt />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  data.applications = [];
  data.jobs = [];
  registration.pushState.mockReturnValue('off');
  registration.promptDismissedRecently.mockReturnValue(false);
});
afterEach(() => useAuthStore.setState({ isAuthenticated: false, user: null }));

describe('PushPrompt', () => {
  it('stays hidden for a worker who has not applied yet', () => {
    renderFor('worker', '/worker/jobs');
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('asks a worker after their first application', () => {
    data.applications = [{ id: 'a1' }];
    renderFor('worker', '/worker/applications');
    expect(screen.getByRole('region', { name: 'Turn on notifications?' })).toBeInTheDocument();
  });

  it('asks an employer after their first job, with the employer wording', () => {
    data.jobs = [{ id: 'j1' }];
    renderFor('employer', '/employer/dashboard');
    expect(screen.getByText(/a worker applies to your job/)).toBeInTheDocument();
  });

  it.each([
    ['dismissed recently', () => registration.promptDismissedRecently.mockReturnValue(true)],
    ['already on', () => registration.pushState.mockReturnValue('on')],
    ['blocked in the browser', () => registration.pushState.mockReturnValue('blocked')],
    ['not supported', () => registration.pushState.mockReturnValue('unsupported')],
  ])('stays hidden when %s', (_name, arrange) => {
    arrange();
    data.applications = [{ id: 'a1' }];
    renderFor('worker', '/worker/applications');
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('never shows over the landing page', () => {
    data.applications = [{ id: 'a1' }];
    renderFor('worker', '/');
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('remembers a dismissal and hides', () => {
    data.applications = [{ id: 'a1' }];
    renderFor('worker', '/worker/applications');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(registration.dismissPrompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('turns notifications on when the user says yes', async () => {
    data.applications = [{ id: 'a1' }];
    renderFor('worker', '/worker/applications');
    fireEvent.click(screen.getByRole('button', { name: 'Yes, turn on' }));
    await vi.waitFor(() => expect(registration.enablePush).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(screen.queryByRole('region')).toBeNull());
  });
});
