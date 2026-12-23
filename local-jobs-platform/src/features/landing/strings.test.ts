import { describe, expect, it } from 'vitest';
import { fill, getLandingStrings } from './strings';

/** Every string with its path, so en and hi can be compared leaf by leaf (the type already forces the same keys). */
function leaves(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((item, i) => leaves(item, `${path}[${i}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => leaves(item, path ? `${path}.${key}` : key));
  return [];
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('landing strings', () => {
  it('has the same items and the same {placeholders} in Hindi as in English', () => {
    const en = leaves(getLandingStrings('en'));
    const hi = new Map(leaves(getLandingStrings('hi')));
    expect([...hi.keys()]).toEqual(en.map(([path]) => path));
    for (const [path, text] of en) {
      expect(hi.get(path), path).toBeTruthy();
      expect(placeholders(hi.get(path)!), path).toEqual(placeholders(text));
    }
  });

  it('fills placeholders and leaves unknown ones visible', () => {
    expect(fill('{count} jobs in {city}', { count: 25, city: 'Pune' })).toBe('25 jobs in Pune');
    expect(fill('{count} jobs', {})).toBe('{count} jobs');
  });
});
