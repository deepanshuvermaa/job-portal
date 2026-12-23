import { describe, expect, it } from 'vitest';
import {
  EMPLOYER_RULES,
  WORKER_RULES,
  employerCompletion,
  workerCompletion,
  type EmployerCompletionInput,
  type WorkerCompletionInput,
} from './profile-completion';

const emptyWorker: WorkerCompletionInput = {
  full_name: null, city: null, locality: null, photo_url: null, skills: null, experience_band: null,
  experience_years: 0, minimum_salary: null, joining_days: null, shift: null, languages: null, voice_intro_url: null,
  aadhaar_front_url: null, verification_status: 'pending',
};
const fullWorker: WorkerCompletionInput = {
  full_name: 'Asha', city: 'Pune', locality: 'Kothrud', photo_url: 'https://x/p.png', skills: ['cook'], experience_band: '1_3',
  experience_years: 1, minimum_salary: 12000, joining_days: '7', shift: 'day', languages: ['hi'], voice_intro_url: 'https://x/v.webm',
  aadhaar_front_url: 'cld:workers/w1/aadhaar_front-1', verification_status: 'pending',
};

const emptyEmployer: EmployerCompletionInput = {
  business_name: null, business_type: null, city: null, locality: null, pincode: null, address: null, description: null,
  gst_number: null, pan_number: null, gst_certificate_url: null, business_license_url: null, company_logo_url: null,
};
const fullEmployer: EmployerCompletionInput = {
  business_name: 'Sharma Store', business_type: 'company', city: 'Agra', locality: 'Sadar', pincode: '282001', address: '1 Mall Road',
  description: 'Grocery', gst_number: '29ABCDE1234F1Z5', pan_number: 'ABCDE1234F', gst_certificate_url: null,
  business_license_url: 'cld:x', company_logo_url: 'https://x/l.png',
};

describe('weights', () => {
  it.each([
    ['worker', WORKER_RULES],
    ['employer', EMPLOYER_RULES],
  ])('%s weights add up to 100 with unique keys', (_name, rules) => {
    expect(rules.reduce((sum, rule) => sum + rule.weight, 0)).toBe(100);
    expect(new Set(rules.map(rule => rule.key)).size).toBe(rules.length);
  });
});

describe('workerCompletion', () => {
  it('is 0% and lists every field in next-step order for an empty profile', () => {
    expect(workerCompletion(emptyWorker)).toEqual({ percent: 0, missing: WORKER_RULES.map(rule => rule.key) });
    expect(workerCompletion(emptyWorker).missing[0]).toBe('photo');
  });

  it('is 100% with nothing missing for a full profile', () => {
    expect(workerCompletion(fullWorker)).toEqual({ percent: 100, missing: [] });
  });

  it('subtracts the weight of each missing field', () => {
    expect(workerCompletion({ ...fullWorker, photo_url: null, voice_intro_url: null })).toEqual({ percent: 85, missing: ['photo', 'voice_intro'] });
  });

  it('treats blank text and empty lists as missing', () => {
    expect(workerCompletion({ ...fullWorker, locality: '  ', skills: [], languages: [] }).missing).toEqual(['skills', 'languages', 'locality']);
  });

  it('counts a fresher as an answer, but not the default 0 years', () => {
    expect(workerCompletion({ ...fullWorker, experience_band: 'fresher', experience_years: 0 }).missing).toEqual([]);
    expect(workerCompletion({ ...fullWorker, experience_band: null, experience_years: 0 }).missing).toEqual(['experience']);
    expect(workerCompletion({ ...fullWorker, experience_band: null, experience_years: 4 }).missing).toEqual([]);
  });

  it('does not count a zero minimum pay', () => {
    expect(workerCompletion({ ...fullWorker, minimum_salary: 0 }).missing).toEqual(['minimum_salary']);
  });

  it('counts an approved worker as having sent the ID, even with no Aadhaar photo on file', () => {
    expect(workerCompletion({ ...fullWorker, aadhaar_front_url: null }).missing).toEqual(['id_document']);
    expect(workerCompletion({ ...fullWorker, aadhaar_front_url: null, verification_status: 'approved' }).missing).toEqual([]);
    expect(workerCompletion({ ...fullWorker, aadhaar_front_url: null, verification_status: 'rejected' }).missing).toEqual(['id_document']);
  });
});

describe('employerCompletion', () => {
  it('is 0% for an empty profile and 100% for a full one', () => {
    expect(employerCompletion(emptyEmployer)).toEqual({ percent: 0, missing: EMPLOYER_RULES.map(rule => rule.key) });
    expect(employerCompletion(fullEmployer)).toEqual({ percent: 100, missing: [] });
  });

  it('accepts either a licence or a GST certificate as business proof', () => {
    const noProof = { ...fullEmployer, business_license_url: null };
    expect(employerCompletion(noProof)).toEqual({ percent: 85, missing: ['business_proof'] });
    expect(employerCompletion({ ...noProof, gst_certificate_url: 'cld:g' }).missing).toEqual([]);
  });

  it('asks for the tax ids before the logo', () => {
    const { missing } = employerCompletion({ ...fullEmployer, gst_number: null, company_logo_url: null });
    expect(missing).toEqual(['gst_number', 'logo']);
  });
});
