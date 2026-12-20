import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('lets a later utility override an earlier one', () => {
    expect(cn('px-4', 'px-2')).toBe('px-2');
    expect(cn('bg-primary-600 text-white', 'bg-red-600')).toBe('text-white bg-red-600');
  });
  it('drops falsy values and keeps unrelated classes', () => {
    const hidden = false;
    expect(cn('input-field pl-10', hidden && 'hidden', undefined, '!text-white')).toBe('input-field pl-10 !text-white');
  });
});
