import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { VerificationStatusNotice } from './VerificationStatusNotice';

vi.mock('../../../services/api', () => ({ api: { post: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

describe('VerificationStatusNotice', () => {
  it('shows nothing unless the profile was rejected', () => {
    const { container } = renderWithProviders(<VerificationStatusNotice kind="worker" profile={{ verification_status: 'pending' }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('gives the reason, the next step and a way to send it again', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { data: { message: 'ok' } } });
    renderWithProviders(<VerificationStatusNotice kind="worker" profile={{ verification_status: 'rejected', rejection_code: 'docs_unclear', rejection_reason: 'Photo cut off' }} />);
    expect(screen.getByText('Why: The documents are not clear. Photo cut off')).toBeInTheDocument();
    expect(screen.getByText(/Upload a clearer photo of your ID/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Update my profile' })).toHaveAttribute('href', '/worker/profile/edit');
    await userEvent.click(screen.getByRole('button', { name: 'Send for review again' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/verification/resubmit'));
  });

  it('falls back to the general next step for a note without a preset', () => {
    renderWithProviders(<VerificationStatusNotice kind="employer" profile={{ verification_status: 'rejected', rejection_reason: 'GST mismatch' }} />);
    expect(screen.getByText('Why: GST mismatch')).toBeInTheDocument();
    expect(screen.getByText('Fix your details, then send your profile for review again.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Update my profile' })).toHaveAttribute('href', '/employer/profile/edit');
  });
});
