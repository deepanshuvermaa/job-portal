/**
 * How complete a worker or employer profile is. The server computes this once and the app only
 * displays it. Rules are listed in "next step" order: the first one missing is what we ask for next.
 * Weights are whole points and each list adds up to 100.
 */

export interface Completion {
  percent: number;
  /** Field keys still empty, in the order to ask for them. */
  missing: string[];
}

interface Rule<P> {
  key: string;
  weight: number;
  filled: (profile: P) => boolean;
}

const hasText = (value: string | null | undefined) => Boolean(value?.trim());
const hasItems = (value: readonly unknown[] | null | undefined) => (value?.length ?? 0) > 0;

function score<P>(rules: readonly Rule<P>[], profile: P): Completion {
  const missing = rules.filter(rule => !rule.filled(profile));
  const missed = missing.reduce((sum, rule) => sum + rule.weight, 0);
  return { percent: 100 - missed, missing: missing.map(rule => rule.key) };
}

export interface WorkerCompletionInput {
  full_name: string | null;
  city: string | null;
  locality: string | null;
  photo_url: string | null;
  skills: string[] | null;
  experience_band: string | null;
  /** Defaults to 0, so only a positive value counts as an answer for profiles that predate `experience_band`. */
  experience_years: number | null;
  minimum_salary: number | null;
  joining_days: string | null;
  shift: string | null;
  languages: string[] | null;
  voice_intro_url: string | null;
  /** The ID counts once it is sent; the Verified badge waits for the check to pass. */
  aadhaar_front_url: string | null;
  /** An approved worker is not asked for an ID: older approvals have no Aadhaar photo, and sending one would reopen the check. */
  verification_status: string | null;
}

export const WORKER_RULES: readonly Rule<WorkerCompletionInput>[] = [
  { key: 'photo', weight: 10, filled: p => hasText(p.photo_url) },
  { key: 'skills', weight: 15, filled: p => hasItems(p.skills) },
  { key: 'experience', weight: 10, filled: p => hasText(p.experience_band) || (p.experience_years ?? 0) > 0 },
  { key: 'minimum_salary', weight: 5, filled: p => (p.minimum_salary ?? 0) > 0 },
  { key: 'joining', weight: 5, filled: p => hasText(p.joining_days) },
  { key: 'shift', weight: 5, filled: p => hasText(p.shift) },
  { key: 'languages', weight: 5, filled: p => hasItems(p.languages) },
  { key: 'locality', weight: 5, filled: p => hasText(p.locality) },
  { key: 'id_document', weight: 15, filled: p => hasText(p.aadhaar_front_url) || p.verification_status === 'approved' },
  { key: 'voice_intro', weight: 5, filled: p => hasText(p.voice_intro_url) },
  { key: 'city', weight: 10, filled: p => hasText(p.city) },
  { key: 'full_name', weight: 10, filled: p => hasText(p.full_name) },
];

export const workerCompletion = (profile: WorkerCompletionInput): Completion => score(WORKER_RULES, profile);

export interface EmployerCompletionInput {
  business_name: string | null;
  business_type: string | null;
  city: string | null;
  locality: string | null;
  pincode: string | null;
  address: string | null;
  description: string | null;
  gst_number: string | null;
  pan_number: string | null;
  gst_certificate_url: string | null;
  business_license_url: string | null;
  company_logo_url: string | null;
}

export const EMPLOYER_RULES: readonly Rule<EmployerCompletionInput>[] = [
  { key: 'address', weight: 10, filled: p => hasText(p.address) },
  { key: 'pincode', weight: 10, filled: p => hasText(p.pincode) },
  { key: 'locality', weight: 5, filled: p => hasText(p.locality) },
  { key: 'gst_number', weight: 10, filled: p => hasText(p.gst_number) },
  { key: 'pan_number', weight: 10, filled: p => hasText(p.pan_number) },
  { key: 'business_proof', weight: 15, filled: p => hasText(p.business_license_url) || hasText(p.gst_certificate_url) },
  { key: 'logo', weight: 10, filled: p => hasText(p.company_logo_url) },
  { key: 'description', weight: 5, filled: p => hasText(p.description) },
  { key: 'business_type', weight: 5, filled: p => hasText(p.business_type) },
  { key: 'city', weight: 10, filled: p => hasText(p.city) },
  { key: 'business_name', weight: 10, filled: p => hasText(p.business_name) },
];

export const employerCompletion = (profile: EmployerCompletionInput): Completion => score(EMPLOYER_RULES, profile);
