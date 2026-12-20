/**
 * The worker profile screen's choices and text rules. The server holds the same vocabularies
 * (domain/constants.ts) and is the judge; these only decide what to offer and when to say "check this".
 */
export const EXPERIENCE_BANDS = ['fresher', 'under_1', '1_3', '3_5', '5_plus'] as const;
export const PAY_PRESETS = [8000, 10000, 12000, 15000, 20000] as const;
export const JOINING_CHOICES = ['immediate', '7', '15', '30'] as const;
export const SHIFTS = ['day', 'night', 'any'] as const;
export const LANGUAGES = ['hi', 'en', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'pa', 'or', 'ml', 'ur'] as const;

export type WorkerTextField = 'full_name' | 'contact_phone' | 'city' | 'state' | 'pincode' | 'address' | 'bio' | 'locality';

const MAX_PAY = 10_000_000;

export const digitsOnly = (max: number) => (text: string) => text.replace(/\D/g, '').slice(0, max);

/** A pay amount in rupees, or null when the box is empty. NaN means "not a valid amount". */
export function parsePay(text: string): number | null {
  if (!text.trim()) return null;
  const amount = Number(text);
  return Number.isInteger(amount) && amount >= 1 && amount <= MAX_PAY ? amount : Number.NaN;
}

const RULES: Partial<Record<WorkerTextField, (text: string) => boolean>> = {
  full_name: (text) => text.length > 0,
  contact_phone: (text) => /^[6-9]\d{9}$/.test(text),
  city: (text) => text.length > 0,
  state: (text) => text.length > 0,
  pincode: (text) => text === '' || /^\d{6}$/.test(text),
};

const ERRORS: Partial<Record<WorkerTextField, string>> = {
  full_name: 'workerProfile.errName',
  contact_phone: 'workerProfile.errPhone',
  city: 'workerProfile.errCity',
  state: 'workerProfile.errState',
  pincode: 'profile.errPincode',
};

/** The translation key of what is wrong with `text`, or undefined when it can be saved. */
export function validateField(field: WorkerTextField, text: string): string | undefined {
  return RULES[field]?.(text) === false ? ERRORS[field] : undefined;
}

export function validatePay(text: string): string | undefined {
  return Number.isNaN(parsePay(text)) ? 'profile.pay.errAmount' : undefined;
}
