import { describe, expect, it } from 'vitest';
import { isValidAadhaar, parseAadhaarText, scanAadhaar } from './ocr';

describe('Aadhaar OCR', () => {
  it('validates the Verhoeff check digit', () => {
    expect(isValidAadhaar('234567890124')).toBe(true);
    expect(isValidAadhaar('234567890123')).toBe(false);
    expect(isValidAadhaar('12345')).toBe(false);
  });

  it('keeps only the last four digits and the printed name', () => {
    const scan = parseAadhaarText('GOVERNMENT OF INDIA NAME: RAVI KUMAR 2345 6789 0124');
    expect(scan).toEqual({ last4: '0124', name: 'RAVI KUMAR', confidence: 85 });
    expect(JSON.stringify(scan)).not.toContain('234567890124');
  });

  it('returns null when no valid number is present', () => {
    expect(parseAadhaarText('NAME: SOMEONE 1234 5678 9012')).toBeNull();
  });

  it('scans an image without exposing the full number', async () => {
    const scan = await scanAadhaar(Buffer.from('image'));
    expect(scan?.last4).toBe('0124');
    expect(JSON.stringify(scan)).not.toMatch(/\d{12}/);
  });
});
