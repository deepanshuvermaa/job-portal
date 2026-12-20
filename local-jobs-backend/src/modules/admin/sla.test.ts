import { describe, expect, it } from 'vitest';
import { slaOf } from './sla';

const NOW = new Date('2026-12-20T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

describe('queue SLA age', () => {
  it.each([
    [1, 'ok'],
    [24, 'ok'],
    [25, 'amber'],
    [48, 'amber'],
    [49, 'red'],
  ] as const)('%i hours old is %s', (hours, sla) => {
    expect(slaOf(hoursAgo(hours), NOW)).toEqual({ age_hours: hours, sla });
  });

  it('never reports a negative age for a clock-skewed row', () => {
    expect(slaOf(new Date(NOW.getTime() + 60_000), NOW).age_hours).toBe(0);
  });
});
