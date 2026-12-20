import { z } from 'zod';
import { idParam } from '../../platform/http/validate';

export const notificationParams = z.object({ notificationId: idParam });
export type NotificationParams = z.infer<typeof notificationParams>;

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

export const preferencesBody = z
  .object({
    whatsapp: z.boolean(),
    push: z.boolean(),
    sms_fallback: z.boolean(),
    quiet_start: clock,
    quiet_end: clock,
  })
  .strict();
export type PreferencesBody = z.infer<typeof preferencesBody>;

export const pushTokenBody = z.object({ token: z.string().min(20).max(4096), platform: z.enum(['web', 'android', 'ios']).default('web') }).strict();
export type PushTokenBody = z.infer<typeof pushTokenBody>;

export const pushTokenRemoveBody = z.object({ token: z.string().min(20).max(4096) }).strict();
export type PushTokenRemoveBody = z.infer<typeof pushTokenRemoveBody>;
