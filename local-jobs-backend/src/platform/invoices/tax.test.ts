import { describe, expect, it } from 'vitest';
import { isIntraState, splitInclusiveGst } from './tax';

const sum = (s: ReturnType<typeof splitInclusiveGst>) => s.taxablePaise + s.cgstPaise + s.sgstPaise + s.igstPaise;

describe('splitInclusiveGst', () => {
  it('splits a listed pack price into taxable value and 9% + 9%', () => {
    // 399 rupees inclusive: 399 / 1.18 = 338.135.. so tax is 60.86 rupees.
    expect(splitInclusiveGst(39_900, true)).toEqual({ taxablePaise: 33_814, cgstPaise: 3043, sgstPaise: 3043, igstPaise: 0, totalPaise: 39_900 });
  });

  it('puts all the tax in IGST between states', () => {
    expect(splitInclusiveGst(39_900, false)).toEqual({ taxablePaise: 33_814, cgstPaise: 0, sgstPaise: 0, igstPaise: 6086, totalPaise: 39_900 });
  });

  it('gives the odd paisa to SGST so CGST + SGST equals the tax', () => {
    const odd = splitInclusiveGst(14_900, true);
    expect(odd.cgstPaise + odd.sgstPaise).toBe(14_900 - odd.taxablePaise);
    expect(odd.sgstPaise - odd.cgstPaise).toBeLessThanOrEqual(1);
  });

  it('adds up exactly for every price from 0 to 20000 paise and the real catalogue', () => {
    const prices = [...Array(20_001).keys(), 49_900, 99_900, 149_900, 69_900];
    for (const price of prices) {
      for (const intra of [true, false]) {
        const split = splitInclusiveGst(price, intra);
        expect(sum(split)).toBe(price);
        expect(split.taxablePaise).toBeGreaterThanOrEqual(0);
        expect(Math.abs(split.taxablePaise * 0.18 - (split.cgstPaise + split.sgstPaise + split.igstPaise))).toBeLessThanOrEqual(1);
      }
    }
  });

  it('rejects amounts that are not whole paise', () => {
    expect(() => splitInclusiveGst(10.5, true)).toThrow(RangeError);
    expect(() => splitInclusiveGst(-1, true)).toThrow(RangeError);
  });
});

describe('isIntraState', () => {
  it('ignores case and spacing, and treats a missing state as local', () => {
    expect(isIntraState(' maharashtra ', 'Maharashtra')).toBe(true);
    expect(isIntraState('Madhya  Pradesh', 'madhya pradesh')).toBe(true);
    expect(isIntraState(null, 'Maharashtra')).toBe(true);
    expect(isIntraState('Gujarat', 'Maharashtra')).toBe(false);
  });
});
