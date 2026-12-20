import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from './ConfirmDialog';

function setup(tone: 'primary' | 'danger' = 'danger') {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <>
      <button>outside</button>
      <ConfirmDialog open title="Delete job?" message="This cannot be undone." tone={tone} confirmLabel="Delete" onConfirm={onConfirm} onCancel={onCancel} />
    </>
  );
  return { onConfirm, onCancel };
}

describe('ConfirmDialog', () => {
  it('is an accessible modal dialog', () => {
    setup();
    const dialog = screen.getByRole('dialog', { name: 'Delete job?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.');
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('focuses Cancel first for destructive actions and closes on Escape', async () => {
    const { onCancel, onConfirm } = setup('danger');
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('traps Tab inside the dialog', async () => {
    setup('danger');
    const close = screen.getByRole('button', { name: 'Close' });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const confirm = screen.getByRole('button', { name: 'Delete' });
    await userEvent.tab();
    expect(confirm).toHaveFocus();
    await userEvent.tab();
    expect(close).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(confirm).toHaveFocus();
    expect(cancel).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'outside' })).not.toHaveFocus();
  });

  it('confirms with Enter on the confirm button', async () => {
    const { onConfirm } = setup('primary');
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
