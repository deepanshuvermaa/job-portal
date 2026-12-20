import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { istWeekday } from '../jobs/period-keys';
import { istDate, istMonth } from './ist';

describe('IST period keys', () => {
  it('switch day at IST midnight, not UTC midnight', () => {
    expect(istDate(new Date('2026-12-20T18:29:00Z'))).toBe('2026-12-20');
    expect(istDate(new Date('2026-12-20T18:30:00Z'))).toBe('2026-12-21');
    expect(istMonth(new Date('2026-12-31T18:30:00Z'))).toBe('2027-01');
  });

  it('give the IST weekday (0 is Sunday)', () => {
    // 21 Dec 2026 is a Monday in India from 18:30 UTC on Sunday the 20th.
    expect(istWeekday(new Date('2026-12-20T18:29:00Z'))).toBe(0);
    expect(istWeekday(new Date('2026-12-20T18:30:00Z'))).toBe(1);
  });
});

/** Every .ts file under src, tests excluded. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return full.endsWith('.ts') && !full.endsWith('.test.ts') ? [full] : [];
  });
}

describe('one home for IST date helpers (#19, wave 4)', () => {
  it('has no second IST day, month or weekday helper outside domain/ist.ts', () => {
    const src = path.resolve(__dirname, '..');
    const copies = sources(src)
      .filter(file => !file.endsWith(path.join('domain', 'ist.ts')))
      .filter(file => /\bistDay\b|\bistMinute\b|IST_OFFSET_MS|Intl\.DateTimeFormat\('en-CA'/.test(readFileSync(file, 'utf8')))
      .map(file => path.relative(src, file));
    expect(copies).toEqual([]);
  });
});
