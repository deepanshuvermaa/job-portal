/**
 * The single, validated configuration. Production fails closed: the process refuses to boot
 * when a secret is missing or a dev-only switch is set. Development needs only DATABASE_URL,
 * the JWT secrets and FIREBASE_PROJECT_ID (CONTRACTS §6 A13).
 */
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

if (process.env.NODE_ENV !== 'test') dotenv.config();

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);
const NOTIFY_CHANNEL_NAMES = ['console', 'whatsapp', 'fcm', 'sms'] as const;
/** CORS compares origins exactly, so a trailing slash or path in the setting would silently block the app. */
const parseOrigins = (list: string) => list.split(',').map(o => o.trim().replace(/\/+$/, '')).filter(Boolean);
const flag = z.enum(['true', 'false']).default('false').transform(v => v === 'true');
const flagOn = z.enum(['true', 'false']).default('true').transform(v => v === 'true');
/** A bare domain: lower-case labels joined by dots, no scheme, port, path or trailing dot. */
const BARE_DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** Next to `dist/` in the image (/app/public), wherever the process was started from. */
const DEFAULT_SITE_DIR = path.resolve(__dirname, '../../public');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(0).default(5000),
    /**
     * The bare apex domain the one service answers on (example.com). Required in production: `www.` redirects to it,
     * and the app's own origin is https://<SITE_HOST>.
     */
    SITE_HOST: z.string().trim().toLowerCase().optional(),
    /** The built web app. Defaults to the image's public folder; a relative value is resolved from the working dir. */
    SITE_DIR: z.string().default(DEFAULT_SITE_DIR).transform(dir => path.resolve(dir)),
    /** Run the scheduler and background tasks in this process. Launch runs one replica with it on; extra replicas set false. */
    RUN_WORKER: flagOn,
    /** The public web address. Defaults to https://<SITE_HOST> in production and to Vite's in development. */
    FRONTEND_URL: z.string().url().optional(),
    /** Extra browser origins allowed by CORS, comma-separated. The app itself is same-origin and needs none. */
    CORS_ORIGINS: z.string().optional(),

    DATABASE_URL: z.string().min(1),
    DATABASE_SSL: flag,
    DATABASE_POOL_MAX: positiveInt(10),

    JWT_SECRET: z.string().min(16),
    JWT_REFRESH_SECRET: z.string().min(16),
    JWT_EXPIRES_IN: z.string().default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),

    FIREBASE_PROJECT_ID: z.string().min(1),
    FIREBASE_SERVICE_ACCOUNT: z.string().optional(),
    FIREBASE_AUTH_EMULATOR_HOST: z.string().optional(),

    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),

    RAZORPAY_KEY_ID: z.string().optional(),
    RAZORPAY_KEY_SECRET: z.string().optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
    PAYMENTS_MOCK: flag,

    /** Comma-separated delivery channels to run: console, whatsapp, fcm, sms. Each needs its config below. */
    NOTIFY_CHANNELS: z
      .string()
      .default('console')
      .transform(v => v.split(',').map(c => c.trim()).filter(Boolean))
      .pipe(z.array(z.enum(NOTIFY_CHANNEL_NAMES)).min(1)),
    WHATSAPP_TOKEN: z.string().optional(),
    WHATSAPP_PHONE_ID: z.string().optional(),
    WHATSAPP_API_BASE: z.string().url().default('https://graph.facebook.com/v21.0'),
    MSG91_AUTH_KEY: z.string().optional(),
    MSG91_TEMPLATE_ID: z.string().optional(),
    MSG91_API_BASE: z.string().url().default('https://control.msg91.com/api/v5'),
    /** Seller identity printed on invoices. SELLER_STATE decides CGST+SGST (same state) or IGST. */
    SELLER_STATE: z.string().min(1).default('Maharashtra'),
    SELLER_LEGAL_NAME: z.string().min(1).default('LocalJobs'),
    SELLER_GSTIN: z.string().optional(),
    SELLER_ADDRESS: z.string().optional(),

    SENTRY_DSN: z.string().url().optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    RATE_LIMIT_GLOBAL_PER_MIN: positiveInt(300),
    RATE_LIMIT_WRITE_PER_MIN: positiveInt(60),
    /** Sign-ins per phone number (or Firebase uid) per 15 minutes. */
    RATE_LIMIT_AUTH_PER_15MIN: positiveInt(30),
    /** Ceiling per IP: carrier CGNAT puts many real users behind one address, so it sits far above the per-phone limit. */
    RATE_LIMIT_AUTH_IP_PER_15MIN: positiveInt(300),
    RATE_LIMIT_REFRESH_PER_15MIN: positiveInt(120),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const fail = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    const requiredInProduction = [
      'FIREBASE_SERVICE_ACCOUNT',
      'CLOUDINARY_CLOUD_NAME',
      'CLOUDINARY_API_KEY',
      'CLOUDINARY_API_SECRET',
    ] as const;
    for (const key of requiredInProduction) if (!env[key]) fail(key, 'is required in production');
    // Razorpay is optional while employer payments stay off (the admin switch refuses to turn on without it),
    // but a half-set trio would take payments that can never be verified.
    const razorpay = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'] as const;
    if (razorpay.some(key => env[key])) {
      for (const key of razorpay) if (!env[key]) fail(key, 'is required in production once any Razorpay setting is present');
    }
    if (!env.SITE_HOST) fail('SITE_HOST', 'is required in production (the bare domain, for example example.com)');
    else if (!BARE_DOMAIN.test(env.SITE_HOST)) fail('SITE_HOST', 'must be a bare domain such as example.com: no https://, port or path');
    else if (env.SITE_HOST.startsWith('www.')) fail('SITE_HOST', 'must be the apex domain; www.<domain> is redirected to it');
    if (env.FRONTEND_URL && new URL(env.FRONTEND_URL).protocol !== 'https:') fail('FRONTEND_URL', 'must be an https URL in production');
    if (env.CORS_ORIGINS && parseOrigins(env.CORS_ORIGINS).some(o => !/^https:\/\/[^/*\s]+$/.test(o))) {
      fail('CORS_ORIGINS', 'must list https origins only, with no path and no wildcard');
    }
    const channelConfig = {
      whatsapp: ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID'],
      sms: ['MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID'],
      fcm: ['FIREBASE_SERVICE_ACCOUNT'],
      console: [],
    } as const;
    for (const channel of env.NOTIFY_CHANNELS) {
      for (const key of channelConfig[channel]) if (!env[key]) fail(key, `is required in production when NOTIFY_CHANNELS includes ${channel}`);
    }
    if (env.JWT_SECRET.length < 32) fail('JWT_SECRET', 'must be at least 32 characters in production');
    if (env.JWT_REFRESH_SECRET.length < 32) fail('JWT_REFRESH_SECRET', 'must be at least 32 characters in production');
    if (env.JWT_SECRET === env.JWT_REFRESH_SECRET) fail('JWT_REFRESH_SECRET', 'must differ from JWT_SECRET');
    if (env.PAYMENTS_MOCK) fail('PAYMENTS_MOCK', 'must not be enabled in production');
    if (env.FIREBASE_AUTH_EMULATOR_HOST) fail('FIREBASE_AUTH_EMULATOR_HOST', 'must not be set in production');
    // docs/runbooks/railway.env.example marks every value the owner must fill with CHANGE_ME; refuse one left in.
    for (const [key, value] of Object.entries(env)) {
      if (typeof value === 'string' && /change_me/i.test(value)) fail(key, 'still holds a CHANGE_ME placeholder (railway.env.example)');
    }
  });

const DEV_FRONTEND_URL = 'http://localhost:5173';

type RawConfig = z.infer<typeof envSchema>;
export type AppConfig = Omit<RawConfig, 'FRONTEND_URL' | 'CORS_ORIGINS'> & { FRONTEND_URL: string; CORS_ORIGINS: string };

/** Parses an environment. Error text names variables only, never their values. */
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value !== ''));
  const result = envSchema.safeParse(present);
  if (!result.success) {
    const problems = result.error.issues.map(issue => {
      const name = issue.path.join('.');
      return issue.code === z.ZodIssueCode.custom ? `${name} ${issue.message}` : `${name} is missing or invalid`;
    });
    throw new Error(`Invalid configuration: ${problems.join('; ')}`);
  }
  const { FRONTEND_URL, SITE_HOST, CORS_ORIGINS } = result.data;
  const ownOrigin = SITE_HOST && result.data.NODE_ENV === 'production' ? `https://${SITE_HOST}` : DEV_FRONTEND_URL;
  return { ...result.data, FRONTEND_URL: FRONTEND_URL ?? ownOrigin, CORS_ORIGINS: CORS_ORIGINS ?? '' };
}

export const config = loadConfig(process.env);

export const isProduction = () => config.NODE_ENV === 'production';

/** Mock payments need an explicit opt-in and are impossible in production. */
export const paymentsMockEnabled = () => !isProduction() && config.PAYMENTS_MOCK;

export function allowedOrigins(): string[] {
  const local = isProduction() ? [] : [DEV_FRONTEND_URL];
  return [...new Set([new URL(config.FRONTEND_URL).origin, ...parseOrigins(config.CORS_ORIGINS), ...local])];
}
