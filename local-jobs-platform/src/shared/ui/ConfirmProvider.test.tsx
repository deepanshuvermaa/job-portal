import { Suspense } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { translations } from '../../utils/translations';
import { ConfirmProvider } from './ConfirmProvider';
import { useConfirm } from './useConfirm';

const english = translations.en;
afterEach(() => {
  translations.en = english;
});

const Asker = () => {
  const confirmAction = useConfirm();
  return <button onClick={() => void confirmAction({ title: 'Close this job?' })}>Ask</button>;
};

const renderApp = () =>
  render(
    <Suspense fallback={<p>whole app waiting</p>}>
      <ConfirmProvider>
        <p>Landing content</p>
        <Asker />
      </ConfirmProvider>
    </Suspense>
  );

describe('ConfirmProvider', () => {
  it('renders nothing and does not hold the app back while closed, even before the dictionary arrives', () => {
    delete translations.en;
    renderApp();
    expect(screen.getByText('Landing content')).toBeInTheDocument();
    expect(screen.queryByText('whole app waiting')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens the dialog when asked', async () => {
    renderApp();
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByRole('dialog', { name: 'Close this job?' })).toBeInTheDocument();
  });
});
