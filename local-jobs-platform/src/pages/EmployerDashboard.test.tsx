import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { api } from '../services/api';
import { renderWithProviders } from '../test/render';
import { EmployerDashboard } from './EmployerDashboard';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

afterEach(() => vi.restoreAllMocks());

describe('EmployerDashboard', () => {
  it('loads without React reporting invalid DOM nesting (QE-10)', async () => {
    // Never resolves, so the stat values stay as skeleton blocks, which are divs.
    vi.mocked(api.get).mockImplementation(() => new Promise(() => {}));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderWithProviders(<EmployerDashboard />);
    expect(await screen.findByText('Open jobs')).toBeInTheDocument();
    const nesting = errors.mock.calls.filter(call => call.some(arg => typeof arg === 'string' && /validateDOMNesting|cannot be a descendant of|cannot contain a nested/.test(arg)));
    expect(nesting).toEqual([]);
  });

  it('counts open and waiting jobs over every job, not just the first page (#11)', async () => {
    vi.mocked(api.get).mockImplementation((url: string) =>
      Promise.resolve({
        data:
          url === '/api/employers/jobs'
            ? { success: true, data: [{ id: 'j1', title: 'Cook', city: 'Pune', status: 'open' }], pagination: { page: 1, limit: 50, total: 80, totalPages: 2 }, counts: { open: 61, draft: 7, closed: 12 } }
            : { success: true, data: null },
      })
    );
    renderWithProviders(<EmployerDashboard />);
    expect(await screen.findByText('61')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
  });
});
