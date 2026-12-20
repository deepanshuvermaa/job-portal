import { isValidMobile } from '../auth/phone';
import type { EmployerProfile, EmployerProfileUpdate } from './api';

export type ProfileForm = Required<{ [K in keyof EmployerProfileUpdate]: string }>;
export type ProfileErrors = Partial<Record<keyof ProfileForm, string>>;
export type ProfileField = keyof ProfileForm;

export const PROFILE_FIELDS: ProfileField[] = [
  'business_name',
  'business_type',
  'contact_person',
  'contact_phone',
  'industry',
  'employee_count',
  'description',
  'city',
  'state',
  'pincode',
  'locality',
  'address',
  'gst_number',
  'pan_number',
];

export function toProfileForm(profile: EmployerProfile | undefined): ProfileForm {
  return Object.fromEntries(PROFILE_FIELDS.map((field) => [field, String(profile?.[field] ?? '')])) as ProfileForm;
}

const GST = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/** Fields that must be filled or well-formed; every other field accepts any text. Values are translation keys. */
const CHECKS: Partial<Record<ProfileField, { ok: (text: string) => boolean; error: string }>> = {
  business_name: { ok: (text) => text.trim().length > 0, error: 'employerProfile.errBusinessName' },
  contact_phone: { ok: isValidMobile, error: 'employerProfile.errPhone' },
  city: { ok: (text) => text.trim().length > 0, error: 'employerProfile.errCity' },
  pincode: { ok: (text) => !text || /^\d{6}$/.test(text), error: 'employerProfile.errPincode' },
  gst_number: { ok: (text) => !text || GST.test(text.trim().toUpperCase()), error: 'employerProfile.errGst' },
  pan_number: { ok: (text) => !text || PAN.test(text.trim().toUpperCase()), error: 'employerProfile.errPan' },
};

/** The translation key of what is wrong with `text`, or undefined when it can be saved. */
export function validateField(field: ProfileField, text: string): string | undefined {
  const check = CHECKS[field];
  return check && !check.ok(text) ? check.error : undefined;
}

/** Returns translation keys per field, in form order; empty when the profile can be saved. */
export function validateProfile(form: ProfileForm): ProfileErrors {
  const errors: ProfileErrors = {};
  for (const field of PROFILE_FIELDS) {
    const error = validateField(field, form[field]);
    if (error) errors[field] = error;
  }
  return errors;
}
