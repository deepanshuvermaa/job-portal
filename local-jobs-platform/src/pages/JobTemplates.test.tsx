import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../services/api';
import { renderWithProviders } from '../test/render';
import { JobTemplates } from './JobTemplates';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const TEMPLATE = { id: 'tpl-1', template_name: 'Rider template', title: 'Delivery Rider', city: 'Indore', salary_min: 12000, salary_max: 15000, salary_type: 'monthly' };

function setup() {
  vi.mocked(api.get).mockImplementation(() => Promise.resolve({ data: { success: true, data: [TEMPLATE] } }));
  vi.mocked(api.delete).mockImplementation(() => Promise.resolve({ data: { success: true, data: null } }));
  renderWithProviders(<JobTemplates />);
}

describe('JobTemplates', () => {
  it('asks before deleting and does nothing when cancelled', async () => {
    setup();
    const deletesBefore = vi.mocked(api.delete).mock.calls.length;
    await userEvent.click(await screen.findByRole('button', { name: 'Delete template' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete "Rider template"?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(vi.mocked(api.delete).mock.calls.length).toBe(deletesBefore);
  });

  it('deletes only after the employer confirms', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete template' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete template' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/employers/templates/tpl-1'));
  });

  it('shows pay in the Indian format', async () => {
    setup();
    expect(await screen.findByText(/₹12,000–15,000/)).toBeInTheDocument();
  });
});
