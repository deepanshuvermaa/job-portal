import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import type { ApplicationStatus } from '../api';
import { renderWithProviders } from '../../../test/render';
import { useAppStore } from '../../../store/appStore';
import { ApplicationTimeline } from './ApplicationTimeline';
import { HirePanel } from './HirePanel';
import { HireRequests } from './HireRequests';
import { ApplicantCard } from './ApplicantCard';
import { AxiosError, AxiosHeaders } from 'axios';
import toast from 'react-hot-toast';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const NOW = '2026-12-20T10:00:00Z';

describe('HirePanel', () => {
  it('asks the worker only once the employer has said yes, and confirms with one tap', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, data: { outcome: 'hired', job_filled: false } } });
    const application = { id: 'app-1', status: 'shortlisted', hire_confirmed_by_employer_at: NOW, hire_confirmed_by_worker_at: null };
    renderWithProviders(<HirePanel side="worker" application={application} counterpart="Quick Mart" jobTitle="Rider" />);
    // QW-07: the offer names the job, since a worker may have applied to several of this employer's jobs.
    expect(screen.getByText('Quick Mart wants to hire you for Rider')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, I will join' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/applications/app-1/confirm-hire'));
  });

  it('falls back to the plain offer when the job title is unknown', () => {
    const application = { id: 'app-1', status: 'shortlisted', hire_confirmed_by_employer_at: NOW, hire_confirmed_by_worker_at: null };
    renderWithProviders(<HirePanel side="worker" application={application} counterpart="Quick Mart" />);
    expect(screen.getByText('Quick Mart wants to hire you')).toBeInTheDocument();
  });

  it('shows nothing to answer before the other side has confirmed', () => {
    const application = { id: 'app-1', status: 'shortlisted', hire_confirmed_by_employer_at: null, hire_confirmed_by_worker_at: null };
    const { container } = renderWithProviders(<HirePanel side="worker" application={application} counterpart="Quick Mart" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('tells the employer who is being waited for, and celebrates a finished hire', () => {
    const waiting = { id: 'a', status: 'shortlisted', hire_confirmed_by_employer_at: NOW, hire_confirmed_by_worker_at: null };
    const { unmount } = renderWithProviders(<HirePanel side="employer" application={waiting} counterpart="Asha" />);
    expect(screen.getByText('Waiting for Asha to say yes')).toBeInTheDocument();
    unmount();
    renderWithProviders(<HirePanel side="employer" application={{ ...waiting, status: 'hired' }} counterpart="Asha" />);
    expect(screen.getByText('Asha is hired. You both confirmed.')).toBeInTheDocument();
  });
});

describe('a hire offer on a job that filled meanwhile (E-06)', () => {
  it('says the job is filled, not that applying is closed', async () => {
    vi.mocked(api.post).mockRejectedValue(
      new AxiosError('409', 'ERR', undefined, undefined, {
        status: 409,
        data: { success: false, code: 'JOB_FILLED', error: 'This job has been filled' },
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
      })
    );
    const application = { id: 'app-1', status: 'shortlisted', hire_confirmed_by_employer_at: NOW, hire_confirmed_by_worker_at: null };
    const toastError = vi.spyOn(toast, 'error').mockReturnValue('t');
    renderWithProviders(<HirePanel side="worker" application={application} counterpart="Quick Mart" jobTitle="Rider" />);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, I will join' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('This job has been filled.'));
    toastError.mockRestore();
  });

  it('lists an offer only while the application is open: a closed one is not an offer any more', () => {
    const base = { job_id: 'j', created_at: NOW, hire_confirmed_by_employer_at: NOW, hire_confirmed_by_worker_at: null };
    renderWithProviders(
      <HireRequests applications={[{ ...base, id: 'closed', status: 'rejected', closed_reason: 'job_filled' }, { ...base, id: 'open', status: 'shortlisted' }]} />
    );
    expect(screen.getAllByRole('button', { name: 'Yes, I will join' })).toHaveLength(1);
  });
});

describe('ApplicantCard for a worker who withdrew (E-07)', () => {
  it('shows "Withdrawn by worker" and no actions', () => {
    const applicant = { id: 'a1', worker_id: 'w1', status: 'withdrawn', created_at: NOW, worker_profiles: { full_name: 'Asha' } };
    renderWithProviders(<ApplicantCard applicant={applicant} busy={false} onSchedule={vi.fn()} onHire={vi.fn()} onReject={vi.fn()} />);
    expect(screen.getByText('Withdrawn by worker')).toBeInTheDocument();
    for (const name of ['Schedule interview', 'Hire this person', 'Not suitable']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });
});

describe('ApplicationTimeline on real data', () => {
  const base = { status: 'pending' as ApplicationStatus, created_at: '2026-12-18T10:00:00Z', status_updated_at: '2026-12-18T10:00:00Z', hired_at: null, interview: null };

  it('shows applied only for a new application', () => {
    renderWithProviders(<ApplicationTimeline application={base} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('Applied').closest('li')).toHaveAttribute('aria-current', 'step');
  });

  it('adds an Interview step when one is booked, and reaches Hired with its date', () => {
    const interview = { id: 'i', scheduled_at: '2026-12-22T05:30:00Z', status: 'scheduled' as const, worker_response: 'accepted' as const };
    const { unmount } = renderWithProviders(<ApplicationTimeline application={{ ...base, status: 'shortlisted', interview }} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('Interview').closest('li')).toHaveAttribute('aria-current', 'step');
    unmount();
    renderWithProviders(<ApplicationTimeline application={{ ...base, status: 'hired', hired_at: '2026-12-19T10:00:00Z', interview }} />);
    expect(screen.getByText('Hired').closest('li')).toHaveAttribute('aria-current', 'step');
  });

  it.each([
    ['en', ['Applied', 'Shortlisted', 'Interview', 'Hired']],
    ['hi', ['अप्लाई किया', 'शॉर्टलिस्ट हुए', 'इंटरव्यू', 'नौकरी मिली']],
  ] as const)('renders every %s label in full, wrappable and never clipped', (language, labels) => {
    useAppStore.setState({ language });
    const interview = { id: 'i', scheduled_at: '2026-12-22T05:30:00Z', status: 'scheduled' as const, worker_response: 'accepted' as const };
    renderWithProviders(<ApplicationTimeline application={{ ...base, status: 'shortlisted', interview }} />);
    for (const label of labels) {
      const node = screen.getByText(label);
      expect(node).toBeInTheDocument();
      const classes = node.closest('li')!.className + node.className;
      expect(classes).not.toMatch(/truncate|overflow-hidden|line-clamp|whitespace-nowrap/);
    }
    useAppStore.setState({ language: 'en' });
  });

  it('ends early for a rejected application', () => {
    renderWithProviders(<ApplicationTimeline application={{ ...base, status: 'rejected' }} />);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
