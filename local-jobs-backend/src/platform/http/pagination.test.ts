import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../domain/constants';
import { paginationQuery, searchTerm } from './pagination';

const clean = (raw: string) => searchTerm.parse(raw);

describe('searchTerm', () => {
  it('keeps Hindi words whole, vowel signs and virama included', () => {
    expect(clean('इलेक्ट्रीशियन')).toBe('इलेक्ट्रीशियन');
    expect(clean('  ड्राइवर   इंदौर ')).toBe('ड्राइवर इंदौर');
  });

  it('turns LIKE wildcards and punctuation into spaces', () => {
    expect(clean('100%_cook')).toBe('100 cook');
    expect(clean("delivery'; drop--")).toBe('delivery drop--');
  });

  it('keeps hyphenated words and English as typed', () => {
    expect(clean('Part-time Helper')).toBe('Part-time Helper');
  });
});

describe('paginationQuery page cap (#12)', () => {
  it('accepts pages up to the cap', () => {
    expect(paginationQuery.parse({ page: String(LIMITS.PAGE_MAX) }).page).toBe(LIMITS.PAGE_MAX);
    expect(LIMITS.PAGE_MAX).toBe(200);
  });

  it('refuses a page past the cap instead of running a deep OFFSET', () => {
    const result = paginationQuery.safeParse({ page: '100000', limit: '50' });
    expect(result.success).toBe(false);
  });

  it('still turns junk into page 1', () => {
    expect(paginationQuery.parse({ page: 'abc' }).page).toBe(1);
    expect(paginationQuery.parse({ page: '-3' }).page).toBe(1);
  });
});
