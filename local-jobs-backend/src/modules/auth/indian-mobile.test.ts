import { describe, expect, it } from 'vitest';
import { anonymous, db, useSeededDatabase } from '../../../test/helpers/db-test';

useSeededDatabase();

// The mock accepts `fb:<uid>:<E.164 phone>`, standing in for whatever number Firebase verified.
const token = (phone: string) => `fb:uid-x:${phone}`;
const post = (path: string, body: object) => anonymous().post(path).send(body);

describe('#18: only Indian mobile numbers can sign in', () => {
  it.each([
    ['a foreign number', '+15551234567'],
    ['an Indian landline', '+912212345678'],
    ['a +91 number starting 5', '+915123456789'],
  ])('refuses %s with a clear code, and creates no account', async (_label, phone) => {
    for (const [path, body] of [
      ['/api/firebase-auth/verify', { firebaseToken: token(phone), role: 'worker' }],
      ['/api/firebase-auth/register/worker', { firebaseToken: token(phone), full_name: 'X', city: 'Pune', terms_accepted: true, terms_version: 'v' }],
    ] as const) {
      const res = await post(path, body);
      expect(res.status, path).toBe(400);
      expect(res.body.code, path).toBe('PHONE_NOT_SUPPORTED');
    }
    expect(await db.selectFrom('users').select('id').where('id', '=', 'uid-x').execute()).toEqual([]);
  });

  it('accepts a +91 mobile starting 6–9', async () => {
    const res = await post('/api/firebase-auth/verify', { firebaseToken: token('+916123456789'), role: 'worker' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.phone).toBe('6123456789');
  });
});
