import { describe, expect, it } from 'vitest';
import { render } from '../platform/notify/templates';
import { REJECTION_REASONS, rejectionText } from './rejection-reasons';

const DEVANAGARI = /[\u0900-\u097F]/;

describe('rejectionText', () => {
  it('reads every preset in both languages', () => {
    for (const code of REJECTION_REASONS) {
      expect(rejectionText(code, null, 'en')).toMatch(/^[A-Za-z ]+$/);
      expect(rejectionText(code, null, 'hi')).toMatch(DEVANAGARI);
    }
  });

  it('puts the admin’s note after the preset, and falls back to the note or to nothing', () => {
    expect(rejectionText('duplicate', 'Same as #4', 'en')).toBe('It already exists. Same as #4');
    expect(rejectionText('duplicate', 'Same as #4', 'hi')).toBe('यह पहले से मौजूद है। Same as #4');
    expect(rejectionText(null, 'Free text', 'hi')).toBe('Free text');
    expect(rejectionText('not_a_code', null, 'en')).toBeNull();
    expect(rejectionText(undefined, '  ', 'en')).toBeNull();
  });
});

describe('rejection messages follow the reader’s language (A-06)', () => {
  const params = { reason: null, reasonCode: 'docs_unclear' };

  it.each(['account_rejected', 'job_rejected'])('%s shows the preset in Hindi for a Hindi user, with no English left in it', template => {
    const input = template === 'job_rejected' ? { ...params, jobId: 'j1', jobTitle: 'ड्राइवर' } : params;
    const hi = render(template, input, 'hi', 'worker');
    expect(hi.body).toContain('दस्तावेज़ साफ़ नहीं हैं');
    expect(hi.body).not.toMatch(/documents/i);
    expect(render(template, input, 'en', 'worker').body).toContain('The documents are not clear');
    expect(hi.whatsapp?.variables.join(' ')).toContain('दस्तावेज़');
  });
});
