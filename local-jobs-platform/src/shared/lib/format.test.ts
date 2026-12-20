import { describe, expect, it } from 'vitest';
import { formatDistance, formatINR, formatRelativeTime, formatSalary, formatTime } from './format';

describe('formatINR', () => {
  it('uses Indian digit grouping', () => {
    expect(formatINR(150000)).toBe('₹1,50,000');
    expect(formatINR(999)).toBe('₹999');
  });
});

describe('formatSalary', () => {
  it('shows a range with the pay period in the chosen language', () => {
    expect(formatSalary(12000, 15000, 'monthly', 'en')).toBe('₹12,000–15,000 / month');
    expect(formatSalary(12000, 15000, 'monthly', 'hi')).toBe('₹12,000–15,000 / महीना');
    expect(formatSalary(600, null, 'daily', 'hi')).toBe('₹600+ / दिन');
  });

  it('handles a single amount, an upper bound and no amount', () => {
    expect(formatSalary(8000, 8000, 'monthly', 'en')).toBe('₹8,000 / month');
    expect(formatSalary(null, 20000, 'monthly', 'en')).toBe('Up to ₹20,000 / month');
    expect(formatSalary(null, null, 'monthly', 'hi')).toBe('बातचीत से तय');
  });

  it('falls back to monthly for unknown periods', () => {
    expect(formatSalary(5000, 6000, 'fortnightly', 'en')).toBe('₹5,000–6,000 / month');
  });
});

describe('formatDistance', () => {
  it('uses metres under a kilometre and one decimal under ten', () => {
    expect(formatDistance(0.42, 'en')).toBe('400 m away');
    expect(formatDistance(3.26, 'hi')).toBe('3.3 किमी दूर');
    expect(formatDistance(12.6, 'en')).toBe('13 km away');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  it('speaks in days and hours', () => {
    expect(formatRelativeTime('2026-12-17T12:00:00Z', 'en', now)).toBe('2 days ago');
    expect(formatRelativeTime('2026-12-17T12:00:00Z', 'hi', now)).toBe('परसों');
    expect(formatRelativeTime('2026-12-19T09:00:00Z', 'en', now)).toBe('3 hours ago');
    expect(formatRelativeTime('2026-12-14T12:00:00Z', 'hi', now)).toBe('5 दिन पहले');
  });
  it('says "just now" for the last minute', () => {
    expect(formatRelativeTime('2026-12-19T11:59:40Z', 'en', now)).toBe('just now');
  });
});

describe('formatTime', () => {
  const at = (hour: number) => new Date(2026, 11, 21, hour, 30);

  it('says Hindi times with the Hindi day period (W-12)', () => {
    expect(formatTime(at(18), 'hi')).toBe('शाम 6:30');
    expect(formatTime(at(9), 'hi')).toBe('सुबह 9:30');
    expect(formatTime(at(22), 'hi')).toBe('रात 10:30');
    expect(formatTime(at(18), 'hi')).not.toMatch(/[ap]m/i);
  });

  it('keeps am/pm in English', () => {
    expect(formatTime(at(18), 'en')).toBe('6:30 pm');
  });
});
