/** Indian mobile numbers: 10 digits starting 6–9 (plan §4). */
export const MOBILE_PATTERN = /^[6-9]\d{9}$/;

export function isValidMobile(digits: string): boolean {
  return MOBILE_PATTERN.test(digits);
}

/**
 * Turns whatever was typed, pasted or autofilled ("+91 98765-43210", "098765 43210")
 * into at most 10 national digits.
 */
export function normalizeMobileInput(raw: string): string {
  let d = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
  return d.slice(0, 10);
}

/** "9876543210" → "98765 43210" (partial input is grouped the same way). */
export function formatMobile(digits: string): string {
  return digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
}

/**
 * Live validation: a number that can no longer become valid (wrong first digit) is flagged
 * immediately; an incomplete one only once the field is left.
 */
export function mobileIsInvalid(digits: string, touched: boolean): boolean {
  if (digits.length === 0) return false;
  if (!/^[6-9]/.test(digits)) return true;
  if (digits.length === 10) return !isValidMobile(digits);
  return touched;
}
