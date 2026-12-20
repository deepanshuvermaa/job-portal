import { describe, expect, it } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import { EMPTY_POST_JOB, planLimitOf, savedMessageKey, serverPostJobErrors, toJobPayload, toPostJobForm, validatePostJob } from './postJobForm';
import { toProfileForm, validateProfile } from './profileForm';

describe('validatePostJob', () => {
  it('flags the required fields and backwards ranges', () => {
    expect(validatePostJob(EMPTY_POST_JOB)).toEqual({
      title: 'postJob.errTitle',
      job_type: 'postJob.errCategory',
      description: 'postJob.errDescription',
      city: 'postJob.errCity',
    });
    const errors = validatePostJob({ ...EMPTY_POST_JOB, title: 'Cook', job_type: 'cook', description: 'Cook meals', city: 'Pune', salary_min: '20000', salary_max: '9000', min_age: '40', max_age: '20' });
    expect(errors).toEqual({ salary_max: 'postJob.errSalaryRange', max_age: 'postJob.errAgeRange' });
  });

  it('maps experience bands to whole years and blanks to null', () => {
    const payload = toJobPayload({ ...EMPTY_POST_JOB, title: ' Cook ', city: ' Pune ', experience_required: '3-5', salary_min: '' });
    expect(payload).toMatchObject({ title: 'Cook', city: 'Pune', experience_required: 3, salary_min: null, location: null });
  });
});

const filled = { ...EMPTY_POST_JOB, title: 'Cook', job_type: 'cook', description: 'Cook meals', city: 'Pune' };

describe('pay limits (E-20)', () => {
  it('accepts ₹1 and ₹10,00,000 and refuses what is outside them', () => {
    expect(validatePostJob({ ...filled, salary_min: '1', salary_max: '1000000' })).toEqual({});
    expect(validatePostJob({ ...filled, salary_min: '0' })).toEqual({ salary_min: 'postJob.errPayBounds' });
    expect(validatePostJob({ ...filled, salary_max: '1000001' })).toEqual({ salary_max: 'postJob.errPayBounds' });
    expect(validatePostJob({ ...filled, salary_max: '99999999999' })).toEqual({ salary_max: 'postJob.errPayBounds' });
  });

  it('refuses a maximum below the minimum, and a maximum of zero', () => {
    expect(validatePostJob({ ...filled, salary_min: '9000', salary_max: '8000' })).toEqual({ salary_max: 'postJob.errSalaryRange' });
    expect(validatePostJob({ ...filled, salary_max: '0' })).toEqual({ salary_max: 'postJob.errPayBounds' });
  });
});

describe('server answers on the post-job form', () => {
  const rejection = (status: number, body: unknown) =>
    new AxiosError('fail', 'ERR', undefined, undefined, { status, data: body, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } });

  it('marks the fields the server named, in our own words', () => {
    const error = rejection(400, { code: 'VALIDATION_ERROR', errors: [{ path: 'description', message: 'x' }, { path: 'salary_max', message: 'y' }, { path: 'elsewhere', message: 'z' }] });
    expect(serverPostJobErrors(error)).toEqual({ description: 'postJob.errDescription', salary_max: 'postJob.errPayBounds' });
    expect(serverPostJobErrors(new Error('offline'))).toEqual({});
  });

  it('reads the plan limit from a PLAN_LIMIT answer', () => {
    expect(planLimitOf(rejection(403, { code: 'PLAN_LIMIT', details: { limit: 3 } }))).toBe(3);
    expect(planLimitOf(rejection(403, { code: 'PLAN_LIMIT' }))).toBeNull();
  });

  it('picks the toast from the status the server returned', () => {
    expect(savedMessageKey({ status: 'open' })).toBe('postJob.live');
    expect(savedMessageKey({ status: 'open', moderation_reasons: ['new_employer'] })).toBe('postJob.live');
    expect(savedMessageKey({ status: 'open', moderation_reasons: ['risky_phrase'] })).toBe('postJob.liveChecked');
    expect(savedMessageKey({ status: 'open', moderation_reasons: ['edited_after_approval', 'risky_phrase'] }, 'open')).toBe('postJob.liveChecked');
    expect(savedMessageKey({ status: 'draft', moderation_reasons: ['risky_phrase'] })).toBe('postJob.heldForMoney');
    expect(savedMessageKey({ status: 'draft', moderation_reasons: ['risky_phrase', 'edited_after_approval'] }, 'open')).toBe('postJob.heldForMoney');
    expect(savedMessageKey({ status: 'draft', moderation_reasons: ['new_employer'] })).toBe('postJob.checking');
    expect(savedMessageKey({ status: 'draft' })).toBe('postJob.posted');
    expect(savedMessageKey({ status: 'draft' }, 'open')).toBe('postJob.checking');
    expect(savedMessageKey({ status: 'draft' }, 'draft')).toBe('postJob.savedForReview');
  });
});

describe('toPostJobForm', () => {
  it('starts an edit from what is saved', () => {
    const form = toPostJobForm({ id: 'j', title: 'Cook', city: 'Pune', location: 'Pune', salary_min: '9000.00' as unknown as number, experience_required: 3, perks: ['food'], status: 'open' });
    expect(form).toMatchObject({ title: 'Cook', city: 'Pune', location: '', salary_min: '9000', experience_required: '3-5', perks: ['food'] });
  });
});

describe('validateProfile', () => {
  it('checks phone, pincode, GST and PAN formats', () => {
    const form = { ...toProfileForm(undefined), business_name: 'Sharma Store', city: 'Agra', contact_phone: '12345', pincode: '28200', gst_number: 'bad', pan_number: 'ABCDE1234' };
    expect(validateProfile(form)).toEqual({
      contact_phone: 'employerProfile.errPhone',
      pincode: 'employerProfile.errPincode',
      gst_number: 'employerProfile.errGst',
      pan_number: 'employerProfile.errPan',
    });
    expect(validateProfile({ ...form, contact_phone: '9876543210', pincode: '282001', gst_number: '', pan_number: 'ABCDE1234F' })).toEqual({});
    for (const gst of ['ABCDEFGHIJKLMNO', '111111111111111']) expect(validateProfile({ ...form, contact_phone: '9876543210', pincode: '', gst_number: gst, pan_number: '' })).toEqual({ gst_number: 'employerProfile.errGst' });
    expect(validateProfile({ ...form, contact_phone: '9876543210', pincode: '', gst_number: '29abcde1234f1z5', pan_number: '' })).toEqual({});
  });
});
