import { z } from 'zod';
import { REJECTION_REASONS } from '../../domain/rejection-reasons';
import { idParam, optionalText } from '../../platform/http/validate';

/** What a "User 360" action takes away or changes, said as a preset plus the admin's own words (CONTRACTS A30). */
const reasonFields = {
  reason_code: z.enum(REJECTION_REASONS).optional(),
  note: optionalText(500),
};
const needsReason = (b: { reason_code?: string; note?: string | null }) => Boolean(b.reason_code || b.note);
const REASON_MESSAGE = { message: 'Give a reason', path: ['note'] };

/** The media an admin can unlink, by what the profile calls it. Worker and employer sets differ, so the service checks the pair. */
export const MEDIA_KINDS = ['photo', 'logo', 'voice_intro', 'resume', 'aadhaar_front', 'aadhaar_back', 'gst_certificate', 'business_license', 'pan_card', 'visiting_card'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const mediaParams = z.object({ userId: idParam, kind: z.enum(MEDIA_KINDS) });
export const unlockParams = z.object({ userId: idParam, unlockId: z.string().uuid() });

export const reasonBody = z.object(reasonFields).refine(needsReason, REASON_MESSAGE);
export type ReasonInput = z.infer<typeof reasonBody>;

/** Optional on purpose: restoring or lifting a pause needs no excuse, but a note is welcome. */
export const optionalReasonBody = z.object({ reason: optionalText(500) });
export type OptionalReasonInput = z.infer<typeof optionalReasonBody>;

export const revokeUnlockBody = z.object({ ...reasonFields, refund_credit: z.boolean().default(false) }).refine(needsReason, REASON_MESSAGE);
export type RevokeUnlockInput = z.infer<typeof revokeUnlockBody>;

export const noteBody = z.object({ note: z.string().trim().min(1, 'Write a note first').max(2000) });
export type NoteInput = z.infer<typeof noteBody>;
