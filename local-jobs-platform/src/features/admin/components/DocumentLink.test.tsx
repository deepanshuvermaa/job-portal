import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { DocumentLink } from './DocumentLink';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn() } }));

afterEach(() => vi.unstubAllGlobals());

describe('DocumentLink', () => {
  it('fetches a signed URL for a private cld: reference and opens it', async () => {
    const tab = { opener: {} as unknown, location: { href: '' }, close: vi.fn() };
    const open = vi.fn(() => tab);
    vi.stubGlobal('open', open);
    vi.mocked(api.get).mockResolvedValue({ data: { success: true, data: { url: 'https://signed.example/aadhaar', expires_at: 'x' } } });

    render(<DocumentLink userId="u1" kind="aadhaar_front" stored="cld:job-platform/workers/u1/aadhaar_front-1" label="Aadhaar front" />);
    await userEvent.click(screen.getByRole('button', { name: 'Aadhaar front' }));

    expect(open).toHaveBeenCalledWith('', '_blank');
    expect(api.get).toHaveBeenCalledWith('/api/documents/signed-url', { params: { user_id: 'u1', kind: 'aadhaar_front' } });
    await waitFor(() => expect(tab.location.href).toBe('https://signed.example/aadhaar'));
    expect(tab.opener).toBeNull();
  });

  it('links legacy plain URLs directly without calling the API', () => {
    const callsBefore = vi.mocked(api.get).mock.calls.length;
    render(<DocumentLink userId="u1" kind="pan_card" stored="https://res.cloudinary.com/x/pan.jpg" label="PAN card" />);
    expect(screen.getByRole('link', { name: 'PAN card' })).toHaveAttribute('href', 'https://res.cloudinary.com/x/pan.jpg');
    expect(vi.mocked(api.get).mock.calls.length).toBe(callsBefore);
  });
});
