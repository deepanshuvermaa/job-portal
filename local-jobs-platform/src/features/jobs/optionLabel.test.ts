import { describe, expect, it } from 'vitest';
import { jobTypeLabel } from './optionLabel';

describe('jobTypeLabel', () => {
  it('shows the job type in the user’s language (W-12)', () => {
    expect(jobTypeLabel('delivery', 'hi')).toBe('डिलीवरी');
    expect(jobTypeLabel('factory-worker', 'hi')).toBe('फैक्ट्री वर्कर');
    expect(jobTypeLabel('delivery', 'en')).toBe('Delivery');
  });

  it('also understands jobs stored with the English label', () => {
    expect(jobTypeLabel('Delivery', 'hi')).toBe('डिलीवरी');
    expect(jobTypeLabel('Factory Worker', 'hi')).toBe('फैक्ट्री वर्कर');
  });

  it('shows an unknown type as stored, and nothing for an empty one', () => {
    expect(jobTypeLabel('Tailor', 'hi')).toBe('Tailor');
    expect(jobTypeLabel('', 'hi')).toBeNull();
    expect(jobTypeLabel(undefined, 'hi')).toBeNull();
  });
});
