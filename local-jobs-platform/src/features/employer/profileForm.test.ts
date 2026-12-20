import { describe, expect, it } from 'vitest';
import { validateField } from './profileForm';

describe('employer validateField', () => {
  it('requires the business name, a mobile number and a city', () => {
    expect(validateField('business_name', ' ')).toBe('employerProfile.errBusinessName');
    expect(validateField('contact_phone', '12345')).toBe('employerProfile.errPhone');
    expect(validateField('city', '')).toBe('employerProfile.errCity');
    expect(validateField('contact_phone', '9876543210')).toBeUndefined();
  });

  it('accepts an empty pincode, GSTIN or PAN, but not a half-typed one', () => {
    for (const field of ['pincode', 'gst_number', 'pan_number'] as const) expect(validateField(field, '')).toBeUndefined();
    expect(validateField('pincode', '28200')).toBe('employerProfile.errPincode');
    expect(validateField('gst_number', '29ABCDE1234F1Z')).toBe('employerProfile.errGst');
    expect(validateField('pan_number', 'ABCDE1234')).toBe('employerProfile.errPan');
  });

  it('accepts well-formed tax ids and ignores free-text fields', () => {
    expect(validateField('gst_number', '29ABCDE1234F1Z5')).toBeUndefined();
    expect(validateField('pan_number', 'abcde1234f')).toBeUndefined();
    expect(validateField('description', 'anything')).toBeUndefined();
  });
});
