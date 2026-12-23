import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { AdminTestimonialsPage } from './AdminTestimonialsPage';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const ITEM = { id: 'tm-1', quote: 'Test quote that is long enough.', quote_hindi: 'परीक्षण वाक्य', author_name: 'Test Person', author_role: 'Delivery rider', author_company: 'Testpur', photo_url: null, is_active: true, display_order: 0, created_at: '2026-12-20T10:00:00Z' };

describe('AdminTestimonialsPage', () => {
  it('previews each testimonial and hides one', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [ITEM] } });
    vi.mocked(api.put).mockResolvedValue({ data: { data: { ...ITEM, is_active: false } } });
    renderWithProviders(<AdminTestimonialsPage />);
    const card = (await screen.findByText('Test Person')).closest('article') as HTMLElement;
    expect(within(card).getByText('Delivery rider · Testpur')).toBeInTheDocument();
    expect(within(card).getByText('“परीक्षण वाक्य”')).toBeInTheDocument();
    expect(within(card).getByText('TP')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/testimonials/tm-1', { is_active: false }));
  });

  it('will not publish until the consent box is ticked', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [] } });
    vi.mocked(api.post).mockResolvedValue({ data: { data: { ...ITEM, id: 'tm-2' } } });
    renderWithProviders(<AdminTestimonialsPage />);
    await userEvent.type(screen.getByLabelText(/Their name/), 'Test Person');
    await userEvent.type(screen.getByLabelText(/What they said \(English\)/), 'Found a job near home in a week.');
    await userEvent.click(screen.getByRole('button', { name: 'Add testimonial' }));
    expect(await screen.findByText('Tick this only after the person has agreed')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /agreed to have their name/ })).toHaveFocus();
    expect(api.post).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('checkbox', { name: /agreed to have their name/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add testimonial' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/api/admin/testimonials', {
        author_name: 'Test Person', author_role: '', author_company: '', quote: 'Found a job near home in a week.', quote_hindi: '', is_active: true, display_order: 0, consent: true,
      }),
    );
  });
});
