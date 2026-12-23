import { describe, expect, it } from 'vitest';
import { isValidAadhaar, namesMatch, parseAadhaarText, scanAadhaar } from './ocr';

describe('Aadhaar OCR', () => {
  it('validates the Verhoeff check digit', () => {
    expect(isValidAadhaar('234567890124')).toBe(true);
    expect(isValidAadhaar('234567890123')).toBe(false);
    expect(isValidAadhaar('12345')).toBe(false);
  });

  it('keeps only the last four digits, the printed name and the OCR confidence', () => {
    const scan = parseAadhaarText('GOVERNMENT OF INDIA NAME: RAVI KUMAR 2345 6789 0124', 91.6);
    expect(scan).toEqual({ last4: '0124', name: 'RAVI KUMAR', confidence: 92 });
    expect(JSON.stringify(scan)).not.toContain('234567890124');
  });

  it('stops a labelled name at the date of birth', () => {
    expect(parseAadhaarText('NAME: RAVI KUMAR DOB 01/01/1995 2345 6789 0124')?.name).toBe('RAVI KUMAR');
  });

  it('reads an unlabelled name from the line above the date of birth, as cards print it', () => {
    const card = ['भारत सरकार', 'Government of India', 'राहुल कुमार शर्मा', 'Rahul Kumar Sharma', 'जन्म तिथि/DOB: 01/01/1990', 'पुरुष/ MALE', '2345 6789 0124'].join('\n');
    expect(parseAadhaarText(card)?.name).toBe('RAHUL KUMAR SHARMA');
  });

  it('skips card furniture above the birth line and keeps names that contain those words', () => {
    expect(parseAadhaarText(['Kamalesh Yadav', 'Year of Birth: 1988', '2345 6789 0124'].join('\n'))?.name).toBe('KAMALESH YADAV');
    expect(parseAadhaarText(['Government of India', 'DOB: 01/01/1990', '2345 6789 0124'].join('\n'))?.name).toBeNull();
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

describe('namesMatch', () => {
  it.each([
    ['Ravi Kumar', 'RAVI KUMAR'],
    ['Rahul Sharma', 'RAHUL KUMAR SHARMA'],
    ['rahul  sharma', 'RAHUL SHARMA'],
    ['Rahul Sharma', 'RAHUL SHARNA'],
    ['Sunita Devi', 'SUNITA DEVl'],
  ])('matches %j with %j', (mine, theirs) => {
    expect(namesMatch(mine, theirs)).toBe(true);
  });

  it.each([
    ['Rahul Sharma', 'AMIT VERMA'],
    ['Rahul Sharma', 'RAHUL'],
    ['Rahul', 'RAHUL SHARMA'],
    ['Ram Lal', 'RAN LAL'],
    ['Rahul Sharma', null],
    [null, 'RAHUL SHARMA'],
  ])('does not match %j with %j', (mine, theirs) => {
    expect(namesMatch(mine, theirs)).toBe(false);
  });
});
