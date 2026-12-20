import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { ProtectedRoute } from '../../../components/ProtectedRoute';
import userEvent from '@testing-library/user-event';
import { api } from '../../../services/api';
import { useAppStore } from '../../../store/appStore';
import { useAuthStore } from '../../../store/authStore';
import { renderWithProviders } from '../../../test/render';
import { loadDictionary } from '../../../utils/translations';
import { AccountPage } from './AccountPage';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

beforeEach(async () => {
  await Promise.all([loadDictionary('en'), loadDictionary('hi')]);
  vi.mocked(api.get).mockResolvedValue({ data: { data: { current_version: 'v', accepted_version: 'v', whatsapp_opt_in: false } } });
  useAuthStore.setState({ isAuthenticated: true, user: { id: 'w', role: 'worker' } as never });
});

describe('delete my account (W-14)', () => {
  it.each([
    ['en', '30 days', 'sign in again'],
    ['hi', '30 दिन', 'दोबारा लॉगिन'],
  ] as const)('the confirm dialog says when it is deleted and that signing in again cancels it (%s)', async (lang, days, cancel) => {
    useAppStore.setState({ language: lang });
    renderWithProviders(<AccountPage />);
    await userEvent.click(await screen.findByRole('button', { name: lang === 'en' ? 'Delete my account' : 'मेरा अकाउंट डिलीट करें' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(days);
    expect(dialog).toHaveTextContent(new RegExp(cancel, 'i'));
    expect(dialog).not.toHaveTextContent(/cannot be undone|वापस नहीं किया जा सकता/);
  });

  it('QW-12: after deleting, it lands on home (not back on Account via login) and says the 30-day grace', async () => {
    useAppStore.setState({ language: 'en' });
    vi.mocked(api.post).mockResolvedValue({ data: { data: { deleted: true } } });
    const Where = () => <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
    const toast = (await import('react-hot-toast')).default;
    const success = vi.spyOn(toast, 'success');
    renderWithProviders(
      <Routes>
        <Route element={<ProtectedRoute />}><Route path="/account" element={<AccountPage />} /></Route>
        <Route path="*" element={<Where />} />
      </Routes>,
      { route: '/account' }
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Delete my account' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getAllByRole('button').find((b) => /delete/i.test(b.textContent ?? ''))!);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/));
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(success).toHaveBeenCalledWith(expect.stringMatching(/30 days/));
  });

  it('offers the language switch on the same page (W-05)', async () => {
    useAppStore.setState({ language: 'en' });
    renderWithProviders(<AccountPage />);
    expect(await screen.findByRole('button', { name: 'EN' })).toBeInTheDocument();
  });
});
