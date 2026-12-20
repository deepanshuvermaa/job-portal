import type { ErrorEvent } from '@sentry/node';
import { describe, expect, it } from 'vitest';
import { scrubEvent } from './sentry';

describe('Sentry event scrubbing', () => {
  it('drops bodies, cookies, query strings and credential headers, and masks numbers', () => {
    const event: ErrorEvent = {
      type: undefined,
      message: 'register failed for 9876543210',
      user: { id: 'user-1', ip_address: '203.0.113.9', username: 'x' },
      request: {
        url: 'https://api.example.com/api/firebase-auth/verify?phone=9876543210',
        query_string: 'phone=9876543210',
        cookies: { sid: 'abc' },
        data: { firebaseToken: 'fb-token', phone: '9876543210' },
        headers: { Authorization: 'Bearer abc', cookie: 'sid=abc', 'x-razorpay-signature': 'sig', 'user-agent': 'Mozilla' },
      },
      exception: { values: [{ type: 'Error', value: 'duplicate key: Key (phone)=(+91 9876543210) and aadhaar 2345 6789 0124' }] },
      breadcrumbs: [{ message: 'called 09876543210', data: { url: 'https://graph.example/v1/messages?to=919876543210' } }],
    };
    const out = scrubEvent(event);
    expect(out.request).toEqual({ url: 'https://api.example.com/api/firebase-auth/verify', headers: { 'user-agent': 'Mozilla' } });
    expect(out.user).toEqual({ id: 'user-1' });
    expect(out.message).toBe('register failed for [phone]');
    expect(out.exception?.values?.[0].value).toBe('duplicate key: Key (phone)=([phone]) and aadhaar [number]');
    expect(out.breadcrumbs?.[0]).toEqual({ message: 'called [phone]', data: { url: 'https://graph.example/v1/messages' } });
    expect(JSON.stringify(out)).not.toMatch(/9876543210|fb-token|Bearer|sid=/);
  });

  it('leaves an event without request data intact apart from masking', () => {
    const out = scrubEvent({ type: undefined, exception: { values: [{ type: 'Error', value: 'job 12 failed' }] } });
    expect(out.exception?.values?.[0].value).toBe('job 12 failed');
  });
});
