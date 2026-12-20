import { describe, expect, it } from 'vitest';
import { formatMobile, isValidMobile, mobileIsInvalid, normalizeMobileInput } from '../phone';

describe('phone validation', () => {
  it.each([
    ['9876543210', true],
    ['6000000000', true],
    ['5876543210', false],
    ['0987654321', false],
    ['987654321', false],
    ['98765432101', false],
  ])('%s valid=%s against ^[6-9]\\d{9}$', (value, valid) => {
    expect(isValidMobile(value)).toBe(valid);
  });

  it.each([
    ['+91 98765 43210', '9876543210'],
    ['+91-98765-43210', '9876543210'],
    ['098765 43210', '9876543210'],
    ['919876543210', '9876543210'],
    ['98765abc43210', '9876543210'],
    ['987654321099', '9876543210'],
  ])('normalises %s to %s', (raw, digits) => {
    expect(normalizeMobileInput(raw)).toBe(digits);
  });

  it('formats as 98765 43210, including partial input', () => {
    expect(formatMobile('9876543210')).toBe('98765 43210');
    expect(formatMobile('98765')).toBe('98765');
    expect(formatMobile('987654')).toBe('98765 4');
  });

  it('flags an impossible first digit immediately, an incomplete number only after blur', () => {
    expect(mobileIsInvalid('5', false)).toBe(true);
    expect(mobileIsInvalid('98765', false)).toBe(false);
    expect(mobileIsInvalid('98765', true)).toBe(true);
    expect(mobileIsInvalid('9876543210', true)).toBe(false);
    expect(mobileIsInvalid('', true)).toBe(false);
  });
});
