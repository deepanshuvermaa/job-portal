import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const reporting = vi.hoisted(() => ({
  reportError: vi.fn(),
  reloadOnce: vi.fn(() => false),
}));
vi.mock('./errorReporting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./errorReporting')>()),
  reportError: reporting.reportError,
  reloadOnce: reporting.reloadOnce,
}));

import { AppErrorBoundary } from './AppErrorBoundary';

function Boom({ error }: { error: Error }): never {
  throw error;
}

afterEach(() => {
  reporting.reportError.mockClear();
  reporting.reloadOnce.mockReset();
  reporting.reloadOnce.mockReturnValue(false);
  vi.restoreAllMocks();
});

function renderFailing(error: Error) {
  // React logs caught render errors; keep the test output readable.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return render(
    <AppErrorBoundary>
      <Boom error={error} />
    </AppErrorBoundary>
  );
}

describe('AppErrorBoundary', () => {
  it('renders children while nothing fails', () => {
    render(
      <AppErrorBoundary>
        <p>all good</p>
      </AppErrorBoundary>
    );
    expect(screen.getByText('all good')).toBeInTheDocument();
  });

  it('shows the bilingual recovery screen and reports the error', () => {
    const error = new Error('render failed');
    renderFailing(error);
    expect(screen.getByRole('heading', { name: 'कुछ गड़बड़ हो गई' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /फिर से खोलें/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /होम पर जाएँ/ })).toBeInTheDocument();
    expect(reporting.reportError).toHaveBeenCalledWith(error, expect.objectContaining({ boundary: 'app' }));
  });

  it('reloads instead of reporting when a lazy chunk is missing', () => {
    reporting.reloadOnce.mockReturnValue(true);
    renderFailing(new TypeError('Failed to fetch dynamically imported module: /assets/Jobs.js'));
    expect(reporting.reloadOnce).toHaveBeenCalledTimes(1);
    expect(reporting.reportError).not.toHaveBeenCalled();
  });

  it('reports a missing chunk when the reload was already tried', () => {
    renderFailing(new TypeError('Failed to fetch dynamically imported module: /assets/Jobs.js'));
    expect(reporting.reportError).toHaveBeenCalledTimes(1);
  });
});
