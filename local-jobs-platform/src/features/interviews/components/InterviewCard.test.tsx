import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import type { Interview } from '../api';
import { InterviewCard } from './InterviewCard';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const interview: Interview = {
  id: 'int-1',
  application_id: 'app-1',
  worker_id: 'w-1',
  job_id: 'job-1',
  interview_type: 'in-person',
  scheduled_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  duration_minutes: 30,
  status: 'scheduled',
  worker_response: 'pending',
  job: { id: 'job-1', title: 'Delivery Rider' },
  worker: { full_name: 'Ramesh' },
};

function serve(unlockedIds: string[]) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    const routes: Record<string, unknown> = {
      '/api/billing/status': { employer_payments: false, worker_payments: false, free_active_job_limit: 10 },
      '/api/unlocks': { worker_ids: unlockedIds },
      '/api/unlocks/w-1': { phone: '9876543210', whatsapp_url: 'https://wa.me/919876543210' },
    };
    if (!(url in routes)) return Promise.reject(new Error(`unexpected GET ${url}`));
    return Promise.resolve({ data: { success: true, data: routes[url] } });
  });
}

beforeEach(() => {
  vi.mocked(api.get).mockReset();
});

describe('InterviewCard contact buttons (QE-14)', () => {
  it('offers Call and WhatsApp once the booking has unlocked the number', async () => {
    serve(['w-1']);
    renderWithProviders(<InterviewCard interview={interview} busy={false} onOutcome={() => undefined} />);
    expect(await screen.findByRole('link', { name: /Call 9876543210/ })).toHaveAttribute('href', 'tel:9876543210');
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/919876543210');
  });

  it('shows no unlock button and no number when the worker is not unlocked', async () => {
    serve([]);
    renderWithProviders(<InterviewCard interview={interview} busy={false} onOutcome={() => undefined} />);
    await screen.findByText('Ramesh');
    expect(api.get).toHaveBeenCalledWith('/api/unlocks');
    expect(screen.queryByRole('link', { name: /Call/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /number|unlock/i })).not.toBeInTheDocument();
  });

  it('does not offer a call on a cancelled interview', async () => {
    serve(['w-1']);
    renderWithProviders(<InterviewCard interview={{ ...interview, status: 'cancelled' }} busy={false} />);
    await screen.findByText('Ramesh');
    expect(screen.queryByRole('link', { name: /Call/ })).not.toBeInTheDocument();
  });
});
