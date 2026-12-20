import { beforeEach, describe, expect, it, vi } from 'vitest';
import { removePushToken } from './api';
import { disablePush } from './pushRegistration';

vi.mock('./api', () => ({ registerPushToken: vi.fn(), removePushToken: vi.fn(async () => undefined) }));
vi.mock('firebase/app', () => ({ getApps: () => [], getApp: vi.fn(), initializeApp: vi.fn(() => ({})) }));
const deleteToken = vi.fn(async () => true);
vi.mock('firebase/messaging', () => ({ getMessaging: vi.fn(() => ({})), deleteToken: () => deleteToken() }));

describe('disablePush', () => {
  beforeEach(() => {
    vi.mocked(removePushToken).mockClear();
    deleteToken.mockClear();
    localStorage.clear();
  });

  it('removes the device token on the server with the outgoing session token, then deletes it in Firebase (#2)', async () => {
    localStorage.setItem('push-token', 'fcm-1');
    await disablePush('access-1');
    expect(removePushToken).toHaveBeenCalledWith('fcm-1', 'access-1');
    expect(deleteToken).toHaveBeenCalledOnce();
    expect(localStorage.getItem('push-token')).toBeNull();
  });

  it('does nothing on the network when push was never on', async () => {
    await disablePush('access-1');
    expect(removePushToken).not.toHaveBeenCalled();
    expect(deleteToken).not.toHaveBeenCalled();
  });
});
