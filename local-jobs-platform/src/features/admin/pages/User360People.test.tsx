import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import type { User360 } from '../insight.api';
import { AdminUser360Page } from './AdminUser360Page';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const ALL = ['users.view', 'users.ban', 'users.delete', 'verification.decide', 'reviews.moderate', 'billing.manage'];
const ACTIVE = { state: 'active' as const, restore_until: null };

const base = (over: Partial<User360['account']> = {}): User360['account'] => ({
  id: 'e1', phone: '9000000011', email: null, role: 'employer', is_active: true, is_verified: true, language: 'en', created_at: '2026-12-01T00:00:00Z',
  deleted_at: null, deleted_by: null, banned_at: null, deletion_requested_at: null, anonymised_at: null, terms_version: 'v1', terms_accepted_at: '2026-12-01T00:00:00Z',
  whatsapp_opt_in: true, whatsapp_opt_in_at: null, admin_role: null, sign_in: ACTIVE, ...over,
});

const EMPLOYER: User360 = {
  account: base(),
  profile: {
    user_id: 'e1', business_name: 'Raju Stores', city: 'Pune', state: 'MH', address: '1 MG Road', locality: null, pincode: null, contact_phone: null, verification_status: 'approved',
    rejection_code: null, rejection_reason: null, verified_at: '2026-12-02T00:00:00Z', average_rating: null, total_ratings: 0, total_hires: 0, posting_suspended_at: null,
    gst_number: '27ABCDE1234F1Z5', company_logo_url: 'https://img.test/logo.png', gst_certificate_url: 'cld:x/gst',
  },
  activity_kind: 'jobs',
  activity: [{ id: 'j1', title: 'Driver', status: 'open', created_at: '2026-12-03T00:00:00Z' }],
  payments: [], ledger: [],
  unlocks: [
    { id: 'u1', employer_id: 'e1', worker_id: 'w1', employer_name: 'Raju Stores', worker_name: 'Asha', credits_spent: 1, paid: true, created_at: '2026-12-04T00:00:00Z', revoked_at: null },
  ],
  reports: [], audit: [], interviews: [], invites: [],
  reviews: [{ id: 'rv1', reviewer_id: 'w1', reviewee_id: 'e1', reviewer_name: 'Asha', reviewee_name: 'Raju Stores', rating: 1, comment: 'Rude', job_title: 'Driver', hidden: false, created_at: '2026-12-05T00:00:00Z' }],
  notes: [{ id: 'n1', note: 'Called, no answer', created_at: '2026-12-06T00:00:00Z', admin_phone: '9000000099' }],
  verification_history: [],
};

function mockServer(data: User360, permissions: string[] = ALL) {
  vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: { data: url === '/api/admin/me' ? { role: 'super_admin', permissions } : data } }));
  vi.mocked(api.put).mockResolvedValue({ data: { data: {} } });
  vi.mocked(api.post).mockResolvedValue({ data: { data: {} } });
  vi.mocked(api.delete).mockResolvedValue({ data: { data: {} } });
}

const open = () =>
  renderWithProviders(<Routes><Route path="/admin/users/:userId" element={<AdminUser360Page />} /></Routes>, { route: '/admin/users/e1' });

const dialog = async (name: string) => within(await screen.findByRole('dialog', { name }));

describe('User 360 people actions', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the facts, links jobs to Job 360 and people to their page, and never a raw id as text', async () => {
    mockServer(EMPLOYER);
    open();
    expect(await screen.findByRole('heading', { name: 'Raju Stores' })).toBeInTheDocument();
    expect(screen.getByText('27ABCDE1234F1Z5')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Driver' })).toHaveAttribute('href', '/admin/jobs/j1');
    expect(screen.getByRole('link', { name: 'Asha' })).toHaveAttribute('href', '/admin/users/w1');
    expect(screen.queryByText('u1')).not.toBeInTheDocument();
  });

  it('pauses posting with a preset reason after the dialog, and sends it', async () => {
    mockServer(EMPLOYER);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Pause posting' }));
    const d = await dialog('Pause posting for this employer?');
    await userEvent.click(d.getByRole('button', { name: 'Pause posting' }));
    expect(await d.findByText('Pick a reason or write one.')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    await userEvent.click(d.getByRole('button', { name: 'It looks like a scam' }));
    await userEvent.click(d.getByRole('button', { name: 'Pause posting' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/users/e1/posting/suspend', { reason_code: 'looks_like_scam' }));
  });

  it('lifts a pause after a confirmation', async () => {
    mockServer({ ...EMPLOYER, profile: { ...EMPLOYER.profile!, posting_suspended_at: '2026-12-07T00:00:00Z' } });
    open();
    expect(await screen.findByText('Posting paused')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Allow posting again' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Allow posting again?' })).getByRole('button', { name: 'Allow posting again' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/users/e1/posting/restore', {}));
  });

  it('revokes a contact and offers the refund tick only to billing admins', async () => {
    mockServer(EMPLOYER);
    const first = open();
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke contact' }));
    const d = await dialog('Take Asha\'s contact away?');
    await userEvent.click(d.getByRole('checkbox', { name: 'Also return the credit to the employer' }));
    await userEvent.type(d.getByLabelText('Note (optional if you picked a reason)'), 'Fake business');
    await userEvent.click(d.getByRole('button', { name: 'Revoke contact' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/users/e1/unlocks/u1/revoke', { note: 'Fake business', refund_credit: true }));
    first.unmount();

    mockServer(EMPLOYER, ['users.view', 'users.ban']);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke contact' }));
    expect(screen.queryByRole('checkbox', { name: 'Also return the credit to the employer' })).not.toBeInTheDocument();
  });

  it('gives back a revoked contact after a confirmation', async () => {
    mockServer({ ...EMPLOYER, unlocks: [{ ...EMPLOYER.unlocks[0]!, revoked_at: '2026-12-08T00:00:00Z' }] });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Give back' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Give this contact back?' })).getByRole('button', { name: 'Give back' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/users/e1/unlocks/u1/reinstate', {}));
  });

  it('removes a document with a reason and asks to send it again for verification', async () => {
    mockServer(EMPLOYER);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove GST certificate' }));
    const d = await dialog('Remove this from the profile?');
    await userEvent.type(d.getByLabelText('Note (optional if you picked a reason)'), 'Blurry');
    await userEvent.click(d.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/admin/users/e1/media/gst_certificate', { data: { note: 'Blurry' } }));

    await userEvent.click(await screen.findByRole('button', { name: 'Ask to send again' }));
    const reset = await dialog('Ask for the documents again?');
    await userEvent.click(reset.getByRole('button', { name: 'The documents are not clear' }));
    await userEvent.click(reset.getByRole('button', { name: 'Ask to send again' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/users/e1/verification/reset', { reason_code: 'docs_unclear' }));
  });

  it('rejects a profile with a reason through the verify endpoint', async () => {
    mockServer(EMPLOYER);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const d = await dialog('Reject this profile?');
    await userEvent.click(d.getByRole('button', { name: 'The details do not match the documents' }));
    await userEvent.click(d.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/employers/e1/verify', { status: 'rejected', reason_code: 'details_mismatch' }));
  });

  it('hides a review with a reason and saves an admin note', async () => {
    mockServer(EMPLOYER);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Hide' }));
    const d = await dialog('Hide this review?');
    await userEvent.type(d.getByLabelText('Note (optional if you picked a reason)'), 'Abusive');
    await userEvent.click(d.getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/reviews/rv1/hide', { reason: 'Abusive' }));

    expect(screen.getByText('Called, no answer')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('New note'), 'Asked to call after 6pm');
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/admin/users/e1/notes', { note: 'Asked to call after 6pm' }));
  });

  it('restores an account its owner deleted, but offers no restore for one an admin removed', async () => {
    const grace = { ...EMPLOYER, account: base({ deleted_at: '2026-12-10T00:00:00Z', deleted_by: 'self', is_active: false, sign_in: { state: 'grace', restore_until: '2027-01-09T00:00:00Z' } }) };
    mockServer(grace);
    const first = open();
    await userEvent.click(await screen.findByRole('button', { name: 'Restore account' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Restore this account?' })).getByRole('button', { name: 'Restore account' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/admin/users/e1/restore', {}));
    first.unmount();

    mockServer({ ...EMPLOYER, account: base({ deleted_at: '2026-12-10T00:00:00Z', deleted_by: 'admin', is_active: false, sign_in: { state: 'removed_by_admin', restore_until: null } }) });
    open();
    expect(await screen.findByText('An admin removed this account. It cannot be restored.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore account' })).not.toBeInTheDocument();
  });

  it('hides every action from an admin who may only view', async () => {
    mockServer(EMPLOYER, ['users.view']);
    open();
    await screen.findByRole('heading', { name: 'Raju Stores' });
    for (const name of ['Pause posting', 'Revoke contact', 'Reject', 'Ban', 'Delete account', 'Hide']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Save note' })).toBeInTheDocument();
  });
});
