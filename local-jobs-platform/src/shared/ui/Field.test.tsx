import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Input } from './Input';

describe('Field error', () => {
  it('is announced as an alert, wired to the control, and carries the alert icon', () => {
    render(<Input label="Phone" error="Enter 10 digits" />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Enter 10 digits');
    expect(alert.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    const input = screen.getByLabelText('Phone');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', alert.id);
  });

  it('shows the hint, without an alert, when there is no error', () => {
    render(<Input label="Phone" helperText="No spaces" />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Phone')).toHaveAccessibleDescription('No spaces');
  });
});
