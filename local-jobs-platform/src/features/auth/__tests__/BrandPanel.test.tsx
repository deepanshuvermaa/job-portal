import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { BrandPanel } from '../components/BrandPanel';
import { renderAt } from '../test/render';

vi.mock('../../../services/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/api')>()),
  api: { get: vi.fn() },
}));

const get = vi.mocked(api.get);
const stats = (jobs: number) => ({ data: { success: true, data: { jobs, workers: 10, employers: 5 } } });

function setDesktop(matches: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() });
}

beforeEach(() => setDesktop(true));
afterEach(() => vi.useRealTimers());

describe('brand panel live proof (must never hurt trust)', () => {
  it('shows the open-jobs count with Indian grouping when it is quick and real', async () => {
    get.mockResolvedValue(stats(1240));
    renderAt(<BrandPanel />);
    expect(await screen.findByTestId('brand-live-jobs')).toHaveTextContent('1,240 jobs are open right now');
    expect(get).toHaveBeenCalledWith('/api/public/stats', { timeout: 1500 });
  });

  it.each([0, 1, 24])('hides the line for %i open jobs (never "0 jobs")', async (jobs) => {
    get.mockResolvedValue(stats(jobs));
    renderAt(<BrandPanel />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId('brand-live-jobs')).not.toBeInTheDocument();
    expect(screen.queryByText(/jobs are open/)).not.toBeInTheDocument();
  });

  it('shows 25 or more', async () => {
    get.mockResolvedValue(stats(25));
    renderAt(<BrandPanel />);
    expect(await screen.findByTestId('brand-live-jobs')).toHaveTextContent('25 jobs are open right now');
  });

  it('hides the line when the stats call fails', async () => {
    get.mockRejectedValue(new Error('500'));
    renderAt(<BrandPanel />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId('brand-live-jobs')).not.toBeInTheDocument();
  });

  it('hides the line when the stats call takes longer than 1.5 s, even if it answers later', async () => {
    vi.useFakeTimers();
    get.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(stats(1240)), 2000)) as never);
    renderAt(<BrandPanel />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(screen.queryByTestId('brand-live-jobs')).not.toBeInTheDocument();
  });

  it('does not call the API on mobile, where the panel is hidden', async () => {
    setDesktop(false);
    renderAt(<BrandPanel />);
    await act(async () => {});
    expect(get).not.toHaveBeenCalled();
  });

  it('adds the Devanagari tagline as a Hindi accent in English, not repeated under the Hindi headline', () => {
    get.mockResolvedValue(stats(0));
    const { unmount } = renderAt(<BrandPanel />, { lang: 'en' });
    expect(screen.getByText('अपने शहर में काम पाएं')).toHaveAttribute('lang', 'hi');
    unmount();
    renderAt(<BrandPanel />, { lang: 'hi' });
    expect(screen.queryByText('अपने शहर में काम पाएं')).not.toBeInTheDocument();
  });
});
