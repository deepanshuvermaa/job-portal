import { describe, expect, it } from 'vitest';
import { digitsOnly, parsePay, validateField, validatePay } from '../profileForm';

describe('validateField', () => {
  it('names the field that is wrong and accepts good text', () => {
    expect(validateField('full_name', '')).toBe('workerProfile.errName');
    expect(validateField('full_name', 'Ramesh')).toBeUndefined();
    expect(validateField('contact_phone', '12345')).toBe('workerProfile.errPhone');
    expect(validateField('contact_phone', '9876543210')).toBeUndefined();
    expect(validateField('city', '')).toBe('workerProfile.errCity');
    expect(validateField('state', '')).toBe('workerProfile.errState');
  });

  it('lets the optional fields stay empty but not be half-filled', () => {
    expect(validateField('pincode', '')).toBeUndefined();
    expect(validateField('pincode', '4110')).toBe('profile.errPincode');
    expect(validateField('pincode', '411001')).toBeUndefined();
    expect(validateField('locality', '')).toBeUndefined();
    expect(validateField('bio', '')).toBeUndefined();
  });
});

describe('pay', () => {
  it('reads whole rupees and treats an empty box as clearing the pay', () => {
    expect(parsePay('15000')).toBe(15000);
    expect(parsePay('  ')).toBeNull();
  });

  it('rejects zero, decimals and amounts the server would refuse', () => {
    expect(validatePay('0')).toBe('profile.pay.errAmount');
    expect(validatePay('12.5')).toBe('profile.pay.errAmount');
    expect(validatePay('10000001')).toBe('profile.pay.errAmount');
    expect(validatePay('12000')).toBeUndefined();
    expect(validatePay('')).toBeUndefined();
  });
});

describe('digitsOnly', () => {
  it('drops other characters and stops at the limit', () => {
    expect(digitsOnly(6)('41a1-0017')).toBe('411001');
  });
});
