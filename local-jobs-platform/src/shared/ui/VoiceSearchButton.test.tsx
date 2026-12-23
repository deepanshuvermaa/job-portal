import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VoiceSearchButton } from './VoiceSearchButton';

/** A stand-in for the browser's speech recognition that the test can answer. */
class FakeRecognition {
  static last: FakeRecognition | undefined;
  lang = '';
  interimResults = true;
  maxAlternatives = 0;
  onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  abort = vi.fn(() => this.onend?.());
  constructor() {
    FakeRecognition.last = this;
  }
  say(text: string) {
    act(() => {
      this.onresult?.({ results: [[{ transcript: ` ${text} ` }]] });
      this.onend?.();
    });
  }
}

afterEach(() => {
  delete (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
});

describe('VoiceSearchButton', () => {
  it('is not shown where the browser cannot listen', () => {
    render(<VoiceSearchButton lang="en" label="Search by speaking" onText={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('listens in the page language, fills the words in and can be stopped', async () => {
    (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = FakeRecognition;
    const onText = vi.fn();
    render(<VoiceSearchButton lang="hi" label="बोलकर खोजें" onText={onText} />);
    const mic = screen.getByRole('button', { name: 'बोलकर खोजें' });

    await userEvent.click(mic);
    const heard = FakeRecognition.last!;
    expect(heard.lang).toBe('hi-IN');
    expect(mic).toHaveAttribute('aria-pressed', 'true');
    heard.say('ड्राइवर');
    expect(onText).toHaveBeenCalledWith('ड्राइवर');
    expect(mic).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(mic);
    await userEvent.click(mic);
    expect(FakeRecognition.last!.abort).toHaveBeenCalled();
    expect(mic).toHaveAttribute('aria-pressed', 'false');
  });
});
