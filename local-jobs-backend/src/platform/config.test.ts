import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { allowedOrigins, config as liveConfig, loadConfig } from './config';

const dev = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://app:pw@localhost:5432/localjobs',
  JWT_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  FIREBASE_PROJECT_ID: 'demo-project',
};

const production = {
  ...dev,
  NODE_ENV: 'production',
  FIREBASE_SERVICE_ACCOUNT: '{"project_id":"p"}',
  CLOUDINARY_CLOUD_NAME: 'cloud',
  CLOUDINARY_API_KEY: 'key',
  CLOUDINARY_API_SECRET: 'secret',
  RAZORPAY_KEY_ID: 'rzp_live_x',
  RAZORPAY_KEY_SECRET: 'rzp-secret',
  RAZORPAY_WEBHOOK_SECRET: 'hook-secret',
  SITE_HOST: 'example.com',
};

describe('configuration', () => {
  it('boots in development with only the database URL, JWT secrets and Firebase project (A13)', () => {
    const config = loadConfig(dev);
    expect(config.JWT_EXPIRES_IN).toBe('15m');
    expect(config.JWT_REFRESH_EXPIRES_IN).toBe('30d');
    expect(config.PAYMENTS_MOCK).toBe(false);
    expect(config.DATABASE_POOL_MAX).toBe(10);
  });

  it('boots in production when every secret is present', () => {
    expect(loadConfig(production).NODE_ENV).toBe('production');
  });

  it.each([
    'FIREBASE_SERVICE_ACCOUNT',
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
    'SITE_HOST',
    'DATABASE_URL',
    'JWT_SECRET',
  ])('refuses to boot in production without %s', key => {
    const env: Record<string, string> = { ...production };
    delete env[key];
    expect(() => loadConfig(env)).toThrow(key);
  });

  it('treats an empty value as missing', () => {
    expect(() => loadConfig({ ...production, CLOUDINARY_API_SECRET: '' })).toThrow('CLOUDINARY_API_SECRET');
  });

  describe('Razorpay', () => {
    const trio = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'];
    const withoutRazorpay: Record<string, string> = Object.fromEntries(Object.entries(production).filter(([key]) => !trio.includes(key)));

    it('is optional in production, so the platform can launch with payments off', () => {
      expect(loadConfig(withoutRazorpay).RAZORPAY_KEY_ID).toBeUndefined();
    });

    it.each(trio)(
      'refuses a half-configured trio in production when only %s is set',
      key => {
        const env = { ...withoutRazorpay, [key]: 'x' };
        expect(() => loadConfig(env)).toThrow(trio.find(k => k !== key) as string);
      },
    );
  });

  it('refuses mock payments in production', () => {
    expect(() => loadConfig({ ...production, PAYMENTS_MOCK: 'true' })).toThrow('PAYMENTS_MOCK');
  });

  it('refuses the Firebase Auth emulator in production (A13)', () => {
    expect(() => loadConfig({ ...production, FIREBASE_AUTH_EMULATOR_HOST: 'localhost:9099' })).toThrow(
      'FIREBASE_AUTH_EMULATOR_HOST',
    );
  });

  it.each(['SITE_HOST', 'CLOUDINARY_API_SECRET', 'JWT_SECRET', 'FIREBASE_SERVICE_ACCOUNT'])(
  'refuses an unfilled CHANGE_ME placeholder from railway.env.example in production (%s)',
  key => {
    const value = key === 'JWT_SECRET' ? `CHANGE_ME_${'x'.repeat(40)}` : 'CHANGE_ME';
    expect(() => loadConfig({ ...production, [key]: value })).toThrow(`${key} still holds a CHANGE_ME placeholder`);
  },
);

it('allows a CHANGE_ME value outside production', () => {
  expect(() => loadConfig({ ...production, NODE_ENV: 'development', CLOUDINARY_API_SECRET: 'CHANGE_ME' })).not.toThrow();
});

it('allows the Firebase Auth emulator in development (A13)', () => {
    expect(loadConfig({ ...dev, FIREBASE_AUTH_EMULATOR_HOST: 'localhost:9099' }).FIREBASE_AUTH_EMULATOR_HOST).toBe(
      'localhost:9099',
    );
  });

  it('requires strong, distinct JWT secrets in production', () => {
    expect(() => loadConfig({ ...production, JWT_SECRET: 'x'.repeat(20) })).toThrow('JWT_SECRET');
    expect(() => loadConfig({ ...production, JWT_REFRESH_SECRET: production.JWT_SECRET })).toThrow('JWT_REFRESH_SECRET');
  });

  it.each([
    ['JWT_SECRET', { JWT_SECRET: 'short-but-sensitive-value' }, 'short-but-sensitive-value'],
    ['LOG_LEVEL', { LOG_LEVEL: 'verbose-secret-level' }, 'verbose-secret-level'],
  ])('names %s but never echoes its value', (name, override, value) => {
    let message = '';
    try {
      loadConfig({ ...production, ...override });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain(name);
    expect(message).not.toContain(value);
  });

  it('has no admin password and no Supabase settings', () => {
    const config = loadConfig({ ...dev, ADMIN_PASSWORD: 'x', SUPABASE_URL: 'https://x.supabase.co' });
    expect(Object.keys(config)).not.toContain('ADMIN_PASSWORD');
    expect(Object.keys(config).some(key => key.startsWith('SUPABASE'))).toBe(false);
  });

  describe('domains', () => {
    it('has no baked-in domain: development falls back to localhost, production has no default', () => {
      const config = loadConfig(dev);
      expect(config.FRONTEND_URL).toBe('http://localhost:5173');
      expect(config.CORS_ORIGINS).toBe('');
    });

    it.each([
      ['an http FRONTEND_URL', { FRONTEND_URL: 'http://example.com' }, 'FRONTEND_URL'],
      ['a SITE_HOST with a scheme', { SITE_HOST: 'https://example.com' }, 'SITE_HOST'],
      ['a SITE_HOST with a port', { SITE_HOST: 'example.com:443' }, 'SITE_HOST'],
      ['a SITE_HOST with a path', { SITE_HOST: 'example.com/app' }, 'SITE_HOST'],
      ['a www SITE_HOST (it must be the apex the www redirects to)', { SITE_HOST: 'www.example.com' }, 'SITE_HOST'],
      ['a SITE_HOST with no dot', { SITE_HOST: 'localhost' }, 'SITE_HOST'],
      ['an http CORS origin', { CORS_ORIGINS: 'http://example.com' }, 'CORS_ORIGINS'],
      ['a wildcard CORS origin', { CORS_ORIGINS: 'https://*.example.com' }, 'CORS_ORIGINS'],
      ['a CORS origin with a path', { CORS_ORIGINS: 'https://example.com/app' }, 'CORS_ORIGINS'],
    ])('refuses %s in production', (_label, override, name) => {
      expect(() => loadConfig({ ...production, ...override })).toThrow(name);
    });

    it('compares origins exactly: a trailing slash or a FRONTEND_URL path still yields a bare origin', () => {
      const saved = { ...liveConfig };
      try {
        Object.assign(liveConfig, { FRONTEND_URL: 'https://example.com/app/', CORS_ORIGINS: 'https://www.example.com/, https://api2.example.com' });
        expect(allowedOrigins()).toEqual(expect.arrayContaining(['https://example.com', 'https://www.example.com', 'https://api2.example.com']));
      } finally {
        Object.assign(liveConfig, saved);
      }
    });

    it('allows the localhost dev origin only outside production', () => {
      expect(allowedOrigins()).toContain('http://localhost:5173');
    });
  });

  describe('one service: site, API and worker in one process (D1)', () => {
    it('needs no FRONTEND_URL or CORS_ORIGINS in production: the app is same-origin on https://SITE_HOST', () => {
      const config = loadConfig(production);
      expect(config.SITE_HOST).toBe('example.com');
      expect(config.FRONTEND_URL).toBe('https://example.com');
      expect(config.CORS_ORIGINS).toBe('');
    });

    it('lower-cases SITE_HOST and accepts subdomains of a real domain', () => {
      expect(loadConfig({ ...production, SITE_HOST: 'Jobs.Example.co.in' }).SITE_HOST).toBe('jobs.example.co.in');
    });

    it('serves the site from the image public folder by default, as an absolute path', () => {
      const { SITE_DIR } = loadConfig(dev);
      expect(path.isAbsolute(SITE_DIR)).toBe(true);
      expect(path.basename(SITE_DIR)).toBe('public');
      expect(loadConfig({ ...dev, SITE_DIR: 'web' }).SITE_DIR).toBe(path.resolve('web'));
    });

    it('runs the background worker in-process unless RUN_WORKER=false', () => {
      expect(loadConfig(production).RUN_WORKER).toBe(true);
      expect(loadConfig({ ...production, RUN_WORKER: 'false' }).RUN_WORKER).toBe(false);
      expect(() => loadConfig({ ...production, RUN_WORKER: 'no' })).toThrow('RUN_WORKER');
    });

    it('has no API_ORIGIN: the API is on the same origin', () => {
      expect(Object.keys(loadConfig({ ...production, API_ORIGIN: 'https://api.example.com' }))).not.toContain('API_ORIGIN');
    });
  });

  describe('notification channels', () => {
    it('defaults to the console channel, which needs no credentials', () => {
      expect(loadConfig(production).NOTIFY_CHANNELS).toEqual(['console']);
    });

    it.each([
      ['whatsapp', ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID']],
      ['sms', ['MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID']],
      ['fcm', ['FIREBASE_SERVICE_ACCOUNT']],
    ])('refuses to boot in production with %s enabled but unconfigured', (channel, keys) => {
      const env: Record<string, string> = { ...production, NOTIFY_CHANNELS: `console,${channel}` };
      if (channel === 'fcm') delete env.FIREBASE_SERVICE_ACCOUNT;
      expect(() => loadConfig(env)).toThrow(keys[0] as string);
    });

    it('boots in production once an enabled channel has its credentials', () => {
      const env = { ...production, NOTIFY_CHANNELS: 'whatsapp, sms', WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '1', MSG91_AUTH_KEY: 'k', MSG91_TEMPLATE_ID: 'x' };
      expect(loadConfig(env).NOTIFY_CHANNELS).toEqual(['whatsapp', 'sms']);
    });

    it('does not require credentials for a disabled channel, or in development', () => {
      expect(loadConfig({ ...dev, NOTIFY_CHANNELS: 'whatsapp' }).NOTIFY_CHANNELS).toEqual(['whatsapp']);
    });

    it('rejects an unknown channel name', () => {
      expect(() => loadConfig({ ...dev, NOTIFY_CHANNELS: 'pigeon' })).toThrow('NOTIFY_CHANNELS');
    });
  });
});
