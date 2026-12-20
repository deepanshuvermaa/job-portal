import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../config';
import { initFirebase } from './firebase';

const original = { ...config };
afterEach(() => {
  Object.assign(config, original);
});

describe('Firebase Admin start-up (§3.2 #21)', () => {
  it.each([
    ['malformed JSON', '{"private_key":"-----BEGIN PRIVATE KEY-----super-secret'],
    ['incomplete JSON', '{"project_id":"p","private_key":"-----BEGIN PRIVATE KEY-----super-secret"}'],
  ])('rejects a service account with %s without echoing any of it', (_case, value) => {
    Object.assign(config, { FIREBASE_SERVICE_ACCOUNT: value, FIREBASE_AUTH_EMULATOR_HOST: undefined });
    let message = '';
    try {
      initFirebase();
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message).toBe('FIREBASE_SERVICE_ACCOUNT is not a valid service-account JSON');
  });
});
