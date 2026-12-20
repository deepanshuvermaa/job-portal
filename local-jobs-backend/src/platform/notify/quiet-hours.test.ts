import { describe, expect, it } from 'vitest';
import { quietUntil } from './quiet-hours';

// 2026-12-20 is a Sunday; IST = UTC + 5:30.
const ist = (hhmm: string, day = 20) => new Date(`2026-12-${String(day).padStart(2, '0')}T${hhmm}:00+05:30`);

describe('quietUntil (default 21:00-08:00 IST)', () => {
  it('is null in the daytime', () => {
    expect(quietUntil(ist('08:00'), '21:00', '08:00')).toBeNull();
    expect(quietUntil(ist('14:30'), '21:00', '08:00')).toBeNull();
    expect(quietUntil(ist('20:59'), '21:00', '08:00')).toBeNull();
  });

  it('ends at 08:00 the next morning when it is evening', () => {
    expect(quietUntil(ist('21:00'), '21:00', '08:00')).toEqual(ist('08:00', 21));
    expect(quietUntil(ist('23:59'), '21:00', '08:00')).toEqual(ist('08:00', 21));
  });

  it('ends at 08:00 the same morning when it is after midnight', () => {
    expect(quietUntil(ist('00:00'), '21:00', '08:00')).toEqual(ist('08:00'));
    expect(quietUntil(ist('07:59'), '21:00', '08:00')).toEqual(ist('08:00'));
  });

  it('reads the wall clock in IST, not UTC', () => {
    expect(quietUntil(new Date('2026-12-20T16:00:00Z'), '21:00', '08:00')).not.toBeNull(); // 21:30 IST
    expect(quietUntil(new Date('2026-12-20T15:00:00Z'), '21:00', '08:00')).toBeNull(); // 20:30 IST
  });

  it('supports a window inside one day and an empty window', () => {
    expect(quietUntil(ist('13:00'), '13:00', '15:00')).toEqual(ist('15:00'));
    expect(quietUntil(ist('15:00'), '13:00', '15:00')).toBeNull();
    expect(quietUntil(ist('03:00'), '08:00', '08:00')).toBeNull();
  });

  it('accepts Postgres time strings with seconds', () => {
    expect(quietUntil(ist('22:00'), '21:00:00', '08:00:00')).toEqual(ist('08:00', 21));
  });
});
