import { describe, expect, it } from 'vitest';
import { formatIst } from './text-format';

describe('formatIst', () => {
  it.each([
    ['2026-12-21T00:10:00Z', 'सुबह 5:40'],
    ['2026-12-21T06:30:00Z', 'दोपहर 12:00'],
    ['2026-12-21T12:57:00Z', 'शाम 6:27'],
    ['2026-12-21T16:30:00Z', 'रात 10:00'],
  ])('says Hindi times with the Hindi day period: %s', (iso, time) => {
    const text = formatIst(iso, 'hi');
    expect(text).toContain(time);
    expect(text).not.toMatch(/\b[ap]m\b/i);
  });

  it('keeps am/pm for English', () => {
    expect(formatIst('2026-12-21T12:57:00Z', 'en')).toBe('21 Dec, 6:27 pm');
  });
});
