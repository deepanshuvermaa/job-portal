import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { InvoiceList } from './InvoiceList';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn() } }));

const INVOICE = { id: 'inv-1', invoice_no: 'LJ/2026-27/000001', plan: null, credits: 15, total_paise: 39_900, issued_at: '2026-12-20T05:00:00Z', pdf_ready: true };
const page = (rows: unknown[]) => Promise.resolve({ data: { success: true, data: rows, pagination: { page: 1, limit: 10, total: rows.length, totalPages: 1 } } });

describe('InvoiceList', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
  });

  it('lists invoices with number, date and the GST-inclusive total', async () => {
    vi.mocked(api.get).mockImplementation(() => page([INVOICE]));
    renderWithProviders(<InvoiceList />);
    expect(await screen.findByText('LJ/2026-27/000001')).toBeInTheDocument();
    expect(screen.getByText(/₹399/)).toBeInTheDocument();
  });

  it('names a next step when there are no invoices', async () => {
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/api/billing/status' ? Promise.resolve({ data: { success: true, data: { employer_payments: true, worker_payments: false, free_active_job_limit: 10 } } }) : page([])
    );
    renderWithProviders(<InvoiceList />);
    expect(await screen.findByText('No invoices yet')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Buy credits' })).toBeInTheDocument();
  });

  it('opens the signed link when the server stored the PDF', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url.endsWith('/pdf')) {
        const body = JSON.stringify({ success: true, data: { url: 'https://files.example/inv.pdf', expires_at: null } });
        return Promise.resolve({ data: new Blob([body], { type: 'application/json; charset=utf-8' }) });
      }
      return page([INVOICE]);
    });
    renderWithProviders(<InvoiceList />);
    await userEvent.click(await screen.findByRole('button', { name: 'Download invoice LJ/2026-27/000001' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://files.example/inv.pdf', '_blank', 'noopener'));
    expect(api.get).toHaveBeenCalledWith('/api/payments/invoices/inv-1/pdf', { responseType: 'blob' });
  });
});
