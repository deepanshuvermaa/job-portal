import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NotificationCatalog, NotificationTemplate } from './catalog';
import { render, TEMPLATES } from './templates';

/** One valid parameter set per catalog key; the compiler keeps this in step with the catalog. */
const SAMPLE: { [K in NotificationTemplate]: NotificationCatalog[K] } = {
  application_received: { applicationId: 'a1', jobId: 'j1', jobTitle: 'Driver', workerName: 'Asha' },
  application_shortlisted: { applicationId: 'a1', jobId: 'j1', jobTitle: 'Driver', employerName: 'Quick Mart' },
  application_closed: { applicationId: 'a1', jobTitle: 'Driver', reason: 'job_filled' },
  application_rejected: { applicationId: 'a1', jobId: 'j1', jobTitle: 'Driver', employerName: 'Quick Mart', note: 'We need night shift' },
  application_withdrawn: { applicationId: 'a1', jobId: 'j1', jobTitle: 'Driver', workerName: 'Asha' },
  hire_offer_lapsed: { applicationId: 'a1', jobId: 'j1', jobTitle: 'Driver', workerName: 'Asha' },
  contact_unlocked: { employerName: 'Quick Mart' },
  interview_scheduled: { interviewId: 'i1', jobTitle: 'Driver', employerName: 'Quick Mart', scheduledAt: '2026-12-21T10:00:00.000Z', location: 'Vijay Nagar' },
  interview_cancelled: { interviewId: 'i1', jobTitle: 'Driver', employerName: 'Quick Mart' },
  interview_reminder_24h: { interviewId: 'i1', jobTitle: 'Driver', scheduledAt: '2026-12-21T10:00:00.000Z' },
  interview_reminder_2h: { interviewId: 'i1', jobTitle: 'Driver', scheduledAt: '2026-12-21T10:00:00.000Z' },
  interview_response: { interviewId: 'i1', jobTitle: 'Driver', workerName: 'Asha', response: 'reschedule_requested' },
  hire_confirm_request: { applicationId: 'a1', jobTitle: 'Driver' },
  hired: { applicationId: 'a1', jobTitle: 'Driver' },
  review_prompt: { applicationId: 'a1', jobId: 'j1', jobTitle: 'Driver' },
  job_alert_digest: { count: 4, city: 'Indore' },
  job_alert_instant: { jobId: 'j1', jobTitle: 'Driver', city: 'Indore', distanceKm: 3.4 },
  job_invite: { jobId: 'j1', jobTitle: 'Driver', employerName: 'Acme Logistics', city: 'Indore' },
  job_approved: { jobId: 'j1', jobTitle: 'Driver' },
  job_expired: { jobId: 'j1', jobTitle: 'Driver' },
  job_admin_update: { jobId: 'j1', jobTitle: 'Driver', action: 'closed', reason: 'Duplicate post' },
  interview_cancelled_by_admin: { interviewId: 'i1', jobTitle: 'Driver', otherName: 'Quick Mart', reason: null },
  application_reopened: { applicationId: 'a1', jobTitle: 'Driver' },
  job_rejected: { jobId: 'j1', jobTitle: 'Driver', reason: 'Asks for a fee' },
  payment_receipt: { invoiceNo: 'LJ/2026-27/000001', totalPaise: 118000, credits: 10 },
  account_verified: {},
  account_rejected: { reason: null },
  report_resolved: { reportId: 'r1', outcome: 'acted' },
  posting_suspended: { reason: null, reasonCode: 'policy_violation' },
  posting_restored: {},
  contact_revoked: { workerName: 'Asha', refunded: true },
  media_removed: { kind: 'photo', reason: null, reasonCode: 'policy_violation' },
  verification_reset: { reason: 'Aadhaar photo is cut off' },
  generic_notice: { type: 'job_approved', title: 'Job approved', message: 'Driver is now live', link: null, metadata: {} },
};

const catalogKeys = (): string[] => {
  const source = readFileSync(path.resolve(__dirname, 'catalog.ts'), 'utf8');
  const body = /export interface NotificationCatalog \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '';
  return [...body.matchAll(/^ {2}([a-z_0-9]+):/gm)].map(m => m[1] as string);
};

const DEVANAGARI = /[\u0900-\u097F]/;

describe('template registry', () => {
  it('has a template for every catalog key and nothing else', () => {
    const keys = catalogKeys();
    expect(keys.length).toBeGreaterThan(10);
    expect(Object.keys(TEMPLATES).sort()).toEqual(keys.sort());
  });

  it.each(Object.keys(SAMPLE))('%s renders in EN and HI with every variable supplied', template => {
    for (const role of ['worker', 'employer'] as const) {
      const en = render(template, SAMPLE[template as NotificationTemplate], 'en', role);
      const hi = render(template, SAMPLE[template as NotificationTemplate], 'hi', role);
      for (const message of [en, hi]) {
        expect(message.title.length).toBeGreaterThan(0);
        expect(message.body.length).toBeGreaterThan(0);
        expect(`${message.title} ${message.body}`).not.toMatch(/undefined|null|NaN|\[object/);
        expect(message.link).toMatch(/^\//);
        expect(message.whatsapp === null || message.whatsapp.variables.every(v => v.length > 0)).toBe(true);
      }
      // generic_notice shows its callers' text as written, in both languages.
      if (template === 'generic_notice') continue;
      expect(hi.title).toMatch(DEVANAGARI);
      expect(hi.body).toMatch(DEVANAGARI);
    }
  });

  it('gives WhatsApp the same variables as the text uses, in a stable order', () => {
    const message = render('interview_scheduled', SAMPLE.interview_scheduled, 'en', 'worker');
    expect(message.whatsapp).toEqual({
      name: 'lj_interview_scheduled',
      variables: ['Quick Mart', 'Driver', expect.stringContaining('21 Dec'), 'Vijay Nagar'],
    });
  });

  it('shows times in IST and money in rupees', () => {
    const interview = render('interview_reminder_2h', SAMPLE.interview_reminder_2h, 'en', 'worker');
    expect(interview.body).toContain('3:30 pm');
    const receipt = render('payment_receipt', SAMPLE.payment_receipt, 'en', 'employer');
    expect(receipt.body).toContain('₹1,180');
  });

  it('uses only interview and hire templates for the SMS fallback, and exempts only the T-2h reminder from quiet hours', () => {
    const sms = Object.entries(TEMPLATES).filter(([, def]) => def.channels.smsFallback).map(([name]) => name);
    expect(sms.sort()).toEqual(
      // A cancellation must reach the worker before they travel, so it is SMS-worthy too.
      ['hire_confirm_request', 'hired', 'interview_cancelled', 'interview_cancelled_by_admin', 'interview_reminder_24h', 'interview_reminder_2h', 'interview_response', 'interview_scheduled'],
    );
    const exempt = Object.entries(TEMPLATES).filter(([, def]) => 'ignoresQuietHours' in def).map(([name]) => name);
    expect(exempt).toEqual(['interview_reminder_2h']);
  });

  it('words the instant alert with and without a distance, in both languages', () => {
    const near = SAMPLE.job_alert_instant;
    expect(render('job_alert_instant', near, 'en', 'worker').body).toBe('Driver in Indore, 3.4 km away.');
    expect(render('job_alert_instant', { ...near, distanceKm: 12.6 }, 'hi', 'worker').body).toBe('Driver, Indore, 13 किमी दूर।');
    expect(render('job_alert_instant', { ...near, distanceKm: null }, 'en', 'worker').body).toBe('Driver in Indore.');
    expect(render('job_alert_instant', { ...near, distanceKm: 0.05 }, 'en', 'worker').body).toBe('Driver in Indore, near you.');
    expect(render('job_alert_instant', { ...near, distanceKm: 0 }, 'hi', 'worker').body).toBe('Driver, Indore, आपके पास।');
    expect(render('job_alert_instant', { ...near, distanceKm: 0.4 }, 'hi', 'worker').whatsapp?.variables).toEqual(['Driver', 'Indore', 'आपके पास']);
    expect(render('job_alert_instant', { ...near, distanceKm: null }, 'en', 'worker').whatsapp?.variables).toEqual(['Driver', 'Indore', '-']);
  });

  it('gives the employer the rejection reason when there is one and a next step when there is not', () => {
    expect(render('job_rejected', SAMPLE.job_rejected, 'en', 'employer').body).toBe('Driver was not approved: Asks for a fee.');
    const bare = render('job_rejected', { ...SAMPLE.job_rejected, reason: null }, 'hi', 'employer');
    expect(bare.body).toContain('दोबारा');
    expect(render('job_approved', SAMPLE.job_approved, 'en', 'employer').link).toBe('/employer/jobs/j1/applications');
  });

  it('keeps typed notes, places and reasons apart from the sentence after them (QE-15)', () => {
    const note = { ...SAMPLE.application_rejected, note: 'Need someone with own bike' };
    expect(render('application_rejected', note, 'hi', 'worker').body).toBe(
      'Quick Mart ने Driver के लिए आपको नहीं चुना। उनका संदेश: "Need someone with own bike"। दूसरी नौकरियों के लिए अप्लाई करते रहें।',
    );
    expect(render('application_rejected', { ...note, note: '  Need own bike.  ' }, 'en', 'worker').body).toBe(
      'Quick Mart did not select you for Driver. Their note: "Need own bike". Keep applying, new jobs come in every day.',
    );
    expect(render('application_rejected', { ...note, note: 'अपनी बाइक चाहिए।' }, 'hi', 'worker').body).toContain('उनका संदेश: "अपनी बाइक चाहिए"। दूसरी');
    expect(render('application_rejected', { ...note, note: null }, 'hi', 'worker').body).toBe(
      'Quick Mart ने Driver के लिए आपको नहीं चुना। दूसरी नौकरियों के लिए अप्लाई करते रहें।',
    );
    expect(render('interview_scheduled', { ...SAMPLE.interview_scheduled, location: 'Shop 4, Rajwada.' }, 'hi', 'worker').body).toMatch(/जगह: Shop 4, Rajwada।$/);
    expect(render('interview_scheduled', { ...SAMPLE.interview_scheduled, location: 'Shop 4, Rajwada.' }, 'en', 'worker').body).toMatch(/at Shop 4, Rajwada\.$/);
    expect(render('job_rejected', { ...SAMPLE.job_rejected, reason: 'फीस माँगी है' }, 'hi', 'employer').body).toBe('Driver मंज़ूर नहीं हुई: फीस माँगी है।');
    expect(render('job_rejected', { ...SAMPLE.job_rejected, reasonCode: 'docs_unclear', reason: 'Photo blurry' }, 'hi', 'employer').body).toBe(
      'Driver मंज़ूर नहीं हुई: दस्तावेज़ साफ़ नहीं हैं। Photo blurry।',
    );
    expect(render('account_rejected', { reasonCode: 'docs_unclear', reason: null }, 'hi', 'worker').body).toBe('आपका अकाउंट सत्यापित नहीं हो सका: दस्तावेज़ साफ़ नहीं हैं।');
    expect(render('account_rejected', { reasonCode: null, reason: 'Wrong PAN!' }, 'en', 'worker').body).toBe('We could not verify your account: Wrong PAN!');
  });

  it('words interview replies and hire requests as natural Hindi', () => {
    expect(render('interview_response', { ...SAMPLE.interview_response, response: 'accepted' }, 'hi', 'employer').body).toBe('Asha ने Driver के इंटरव्यू के लिए हाँ कह दी है।');
    expect(render('interview_response', { ...SAMPLE.interview_response, response: 'declined' }, 'hi', 'employer').body).toBe('Asha ने Driver के इंटरव्यू के लिए मना कर दिया है।');
    expect(render('hire_confirm_request', SAMPLE.hire_confirm_request, 'hi', 'worker').body).not.toContain('पक्की हुई है');
    for (const key of Object.keys(SAMPLE) as NotificationTemplate[]) {
      const { title, body } = render(key, SAMPLE[key] as never, 'hi', 'worker');
      expect(`${key}: ${title} ${body}`).not.toMatch(/कृपया|नियोक्ता|खाता/);
    }
  });

  it('links to the role’s own screens', () => {
    expect(render('application_received', SAMPLE.application_received, 'en', 'employer').link).toBe('/employer/jobs/j1/applications');
    expect(render('hired', SAMPLE.hired, 'en', 'worker').link).toBe('/worker/applications');
    expect(render('hired', SAMPLE.hired, 'en', 'employer').link).toBe('/employer/applicants');
    expect(render('interview_response', SAMPLE.interview_response, 'en', 'employer').link).toBe('/employer/interviews');
  });

  it('refuses to render a template that is not in the registry', () => {
    expect(() => render('made_up', {}, 'en', 'worker')).toThrow(/No notification template/);
  });
});
