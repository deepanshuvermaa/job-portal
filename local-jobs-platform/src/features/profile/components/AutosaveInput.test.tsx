import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AutosaveInput } from './AutosaveInput';

const onCommit = vi.fn();
const gst = (text: string) => (/^\d{2}[A-Z]{5}\d{4}[A-Z]\dZ\d$/.test(text) ? undefined : 'employerProfile.errGst');

const setup = (validate?: (text: string) => string | undefined) =>
  render(<AutosaveInput field="locality" label="Area" value="" validate={validate} onCommit={onCommit} />);
const type = (text: string) => fireEvent.change(screen.getByLabelText('Area'), { target: { value: text } });
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  onCommit.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('AutosaveInput', () => {
  it('saves once after a second without typing', () => {
    setup();
    type('Koth');
    wait(900);
    type('Kothrud');
    wait(900);
    expect(onCommit).not.toHaveBeenCalled();
    wait(200);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('Kothrud');
  });

  it('does not save invalid text, and shows no error until the user leaves the field', () => {
    setup(gst);
    type('29ABC');
    wait(1500);
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.blur(screen.getByLabelText('Area'));
    expect(screen.getByRole('alert')).toHaveTextContent('GST');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('saves exactly once when the user leaves before the pause ends', () => {
    setup();
    type('Camp');
    wait(300);
    fireEvent.blur(screen.getByLabelText('Area'));
    wait(2000);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('saves exactly once when the pause ends and the user then leaves', () => {
    setup();
    type('Camp');
    wait(1100);
    fireEvent.blur(screen.getByLabelText('Area'));
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('saves valid text when the screen closes without a blur', () => {
    const { unmount } = setup();
    type('Camp');
    wait(200);
    unmount();
    expect(onCommit).toHaveBeenCalledWith('Camp');
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});
