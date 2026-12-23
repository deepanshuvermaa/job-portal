import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { VerifyId, type IdFields } from './VerifyId';

vi.mock('../../../services/api', () => ({ api: { post: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const SENT: IdFields = { verification_status: 'pending', aadhaar_front_url: 'cld:job-platform/workers/w1/aadhaar_front-1' };

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe('VerifyId', () => {
  it.each<[string, IdFields, string | RegExp]>([
    ['nothing sent yet: why, and that the number stays private', { verification_status: 'pending' }, /Employers never see it\. .* the app shows just the last 4 digits of the number\./],
    ['sent, the check has not finished', { ...SENT, id_check: null }, 'We got your ID photo and are checking it.'],
    ['passed but still waiting, so our team has it', { ...SENT, id_check: 'passed' }, 'We got your ID photo and are checking it.'],
    ['unreadable', { ...SENT, id_check: 'unreadable' }, /could not read the Aadhaar number in your photo\. Please send a clearer photo/],
    ['name mismatch', { ...SENT, id_check: 'name_mismatch' }, /does not match your profile name\. Under “About you”, write your name in English letters/],
    ['duplicate', { ...SENT, id_check: 'duplicate' }, /already used on another LocalJobs account/],
    ['approved', { ...SENT, verification_status: 'approved' }, 'Your ID is verified. Employers see the Verified badge on your profile.'],
    ['rejected', { ...SENT, verification_status: 'rejected', rejection_code: 'docs_unclear', rejection_reason: 'Photo cut off' }, 'Why: The documents are not clear. Photo cut off'],
  ])('%s', (_case, profile, text) => {
    renderWithProviders(<VerifyId profile={profile} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('says our team also looks at a problem, and sends a duplicate to support', () => {
    renderWithProviders(<VerifyId profile={{ ...SENT, id_check: 'duplicate' }} />);
    expect(screen.getByText('Someone from our team will also look at it.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Contact support' })).toHaveAttribute('href', '/contact');
  });

  it('shows only the last 4 digits once verified, and offers nothing more to send', () => {
    renderWithProviders(<VerifyId profile={{ ...SENT, verification_status: 'approved', aadhaar_last4: '0124' }} />);
    expect(screen.getByText('Aadhaar ending in 0124')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take Aadhaar photo' })).not.toBeInTheDocument();
  });

  it('lets a rejected worker send the profile for review again', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { data: { message: 'ok' } } });
    renderWithProviders(<VerifyId profile={{ ...SENT, verification_status: 'rejected', rejection_code: 'docs_unclear' }} />);
    expect(screen.getByText(/Upload a clearer photo of your ID/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take Aadhaar photo' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send for review again' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/verification/resubmit'));
  });

  it('refuses a file the check cannot read, then sends a photo as the Aadhaar front', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { data: { document_type: 'aadhaar_front', url: null, ref: 'cld:x', ocr: 'queued' } } });
    // A phone's picker does not always honour `accept`.
    const user = userEvent.setup({ applyAccept: false });
    renderWithProviders(<VerifyId profile={{ verification_status: 'pending' }} />);
    const input = screen.getByLabelText('Choose Aadhaar photo');

    await user.upload(input, new File(['%PDF-1.4'], 'aadhaar.pdf', { type: 'application/pdf' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please send a photo of the card (JPG or PNG, up to 5 MB).');
    expect(api.post).not.toHaveBeenCalled();

    await user.upload(input, new File(['jpeg'], 'aadhaar.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    const [url, form] = vi.mocked(api.post).mock.calls[0]!;
    expect(url).toBe('/api/workers/upload-document');
    expect((form as FormData).get('documentType')).toBe('aadhaar_front');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('looks again for the check result for a minute after a photo is sent, and stops once it is in', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.post).mockResolvedValue({ data: { data: { document_type: 'aadhaar_front', url: null, ref: 'cld:x', ocr: 'queued' } } });
    let showProfile: (profile: IdFields) => void = () => {};
    const Page = () => {
      const [profile, setProfile] = useState<IdFields>({ verification_status: 'pending' });
      showProfile = setProfile;
      return <VerifyId profile={profile} />;
    };
    const { queryClient } = renderWithProviders(<Page />);
    const refresh = vi.spyOn(queryClient, 'invalidateQueries');
    const lookups = () => refresh.mock.calls.filter(([filter]) => JSON.stringify(filter?.queryKey) === '["worker","profile"]').length;

    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).upload(screen.getByLabelText('Choose Aadhaar photo'), new File(['jpeg'], 'aadhaar.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(lookups()).toBe(1)); // the upload's own refresh
    act(() => showProfile({ ...SENT, id_check: null }));
    act(() => void vi.advanceTimersByTime(10_000));
    expect(lookups()).toBe(3);

    act(() => showProfile({ ...SENT, id_check: 'name_mismatch' }));
    expect(screen.getByText(/does not match your profile name/)).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(60_000));
    expect(lookups()).toBe(3);
  });

  it('does not look again on a plain visit while a check is pending', () => {
    vi.useFakeTimers();
    const { queryClient } = renderWithProviders(<VerifyId profile={{ ...SENT, id_check: null }} />);
    const refresh = vi.spyOn(queryClient, 'invalidateQueries');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(refresh).not.toHaveBeenCalled();
  });
});
