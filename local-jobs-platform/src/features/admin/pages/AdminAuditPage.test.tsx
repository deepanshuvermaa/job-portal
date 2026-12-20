import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { AdminAuditPage } from './AdminAuditPage';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn() } }));

const row = (id: string, action: string, details: unknown) => ({
  id, admin_id: 'a-1', admin_phone: null, action, target_type: 'setting', target_id: 'billing', actor_name: 'Admin', target_name: null, details, created_at: '2026-12-20T08:00:00Z',
});

describe('AdminAuditPage billing rows', () => {
  it('reads as words with the change, never as a raw key or the settings target', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        success: true,
        data: [
          row('1', 'billing_employer_payments_enabled', { from: false, to: true }),
          row('2', 'billing_worker_payments_enabled', { from: true, to: false }),
          row('3', 'billing_free_active_job_limit', { from: 10, to: 5 }),
        ],
      },
    });
    renderWithProviders(<AdminAuditPage />);
    expect(await screen.findByText('Employer payments turned on')).toBeInTheDocument();
    expect(screen.getByText('Changed from off to on')).toBeInTheDocument();
    expect(screen.getByText('Worker payments turned off')).toBeInTheDocument();
    expect(screen.getByText('Changed from 10 to 5')).toBeInTheDocument();
    expect(screen.getAllByText('Free job limit changed').length).toBeGreaterThan(0);
    expect(screen.queryByText(/billing_/)).not.toBeInTheDocument();
    expect(screen.queryByText(/billingID/)).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Employer payments switched' })).toBeInTheDocument();
  });
});
