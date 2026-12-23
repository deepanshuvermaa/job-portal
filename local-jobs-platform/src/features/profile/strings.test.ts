import { describe, expect, it } from 'vitest';
import en from './strings.en';
import hi from './strings.hi';

/** The keys backend/src/domain/profile-completion.ts can put in `missing`. */
const SERVER_KEYS = [
  'photo', 'skills', 'experience', 'minimum_salary', 'joining', 'shift', 'languages', 'locality', 'id_document', 'voice_intro', 'city', 'full_name',
  'address', 'pincode', 'gst_number', 'pan_number', 'business_proof', 'logo', 'description', 'business_type', 'business_name',
];

const keys = (value: unknown, prefix = ''): string[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k))
    : [prefix];

describe('profile strings', () => {
  it('has the same keys in English and Hindi, with Devanagari text in Hindi', () => {
    expect(keys(hi).sort()).toEqual(keys(en).sort());
    expect(hi.profile.saved).toMatch(/[\u0900-\u097F]/);
  });

  it('has a next-step sentence for every key the server can report', () => {
    const steps = Object.keys(en.profile.step);
    expect(SERVER_KEYS.filter((key) => !steps.includes(key))).toEqual([]);
  });
});
