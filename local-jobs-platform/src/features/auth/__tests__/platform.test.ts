import { describe, expect, it } from 'vitest';
import { authEmulatorHost } from '../../../config/firebase';
import { useAuthStore } from '../../../store/authStore';
import { authStrings } from '../strings';
import { makeUser, resetAuthStore } from '../test/render';

describe('Firebase auth emulator guard (CONTRACTS §6 A13)', () => {
  it('never activates in a production build', () => {
    expect(authEmulatorHost({ PROD: true, VITE_FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' })).toBeNull();
  });

  it('activates in dev/test builds when the host is set', () => {
    expect(authEmulatorHost({ PROD: false, VITE_FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' })).toBe('127.0.0.1:9099');
  });

  it('stays off when the host is unset or blank', () => {
    expect(authEmulatorHost({ PROD: false })).toBeNull();
    expect(authEmulatorHost({ PROD: false, VITE_FIREBASE_AUTH_EMULATOR_HOST: '  ' })).toBeNull();
  });
});

describe('authStore persistence (CONTRACTS §5)', () => {
  it("keeps the 'auth-storage' key and state.token / state.refreshToken layout, and nothing pending", () => {
    resetAuthStore();
    useAuthStore.getState().login(makeUser('worker'), 'access-1', 'refresh-1');
    const stored = JSON.parse(window.localStorage.getItem('auth-storage') ?? '{}');
    expect(stored.state.token).toBe('access-1');
    expect(stored.state.refreshToken).toBe('refresh-1');
    expect(Object.keys(stored.state).sort()).toEqual(['isAuthenticated', 'refreshToken', 'token', 'user']);
  });

  it('setToken and logout keep their contract', () => {
    resetAuthStore();
    useAuthStore.getState().setToken('a2', 'r2');
    expect(useAuthStore.getState()).toMatchObject({ token: 'a2', refreshToken: 'r2' });
    useAuthStore.getState().logout();
    expect(useAuthStore.getState()).toMatchObject({ token: null, refreshToken: null, user: null, isAuthenticated: false });
  });
});

describe('auth strings shape', () => {
  const keysOf = (o: object, prefix = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keysOf(v, `${prefix}${k}.`) : [`${prefix}${k}`]));

  it('has identical EN and HI key sets with only string leaves', () => {
    expect(keysOf(authStrings.hi)).toEqual(keysOf(authStrings.en));
    const leaves = (o: object): unknown[] => Object.values(o).flatMap((v) => (v && typeof v === 'object' ? leaves(v) : [v]));
    expect(leaves(authStrings.en).every((v) => typeof v === 'string' && v.length > 0)).toBe(true);
    expect(leaves(authStrings.hi).every((v) => typeof v === 'string' && v.length > 0)).toBe(true);
  });
});
