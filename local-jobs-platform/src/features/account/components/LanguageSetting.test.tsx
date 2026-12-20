import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAppStore } from '../../../store/appStore';
import { renderWithProviders } from '../../../test/render';
import { loadDictionary } from '../../../utils/translations';
import { LanguageSetting } from './LanguageSetting';

beforeEach(async () => {
  await Promise.all([loadDictionary('en'), loadDictionary('hi')]);
  useAppStore.setState({ language: 'hi' });
});

describe('LanguageSetting (W-05)', () => {
  it('switches the signed-in app between Hindi and English at once', async () => {
    renderWithProviders(<LanguageSetting />);
    expect(screen.getByRole('heading', { name: 'भाषा' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'हिंदी' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'EN' }));

    await waitFor(() => expect(useAppStore.getState().language).toBe('en'));
    expect(await screen.findByRole('heading', { name: 'Language' })).toBeInTheDocument();
  });
});
