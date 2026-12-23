/**
 * Aadhaar OCR as a background task (#16). The upload stores the file and enqueues `aadhaar_ocr` in the
 * same transaction; the worker process runs this handler. It reads the private file through a short-lived
 * signed URL, so the image never sits in the API's memory or in the task payload, and keeps only the last
 * four digits and the printed name (CONTRACTS §3).
 *
 * It then decides the ID check, so an admin only sees the exceptions:
 *  - `duplicate`: another live account has the same image, or the same last four digits under the same name;
 *  - `unreadable`: no valid Aadhaar number was found;
 *  - `name_mismatch`: the printed name is not the profile name (see namesMatch);
 *  - `passed`: the worker is approved as an admin would, if they are still waiting for a decision.
 * Anything but `passed` keeps the worker in the admin's ID queue with that reason.
 */
import { createHash } from 'crypto';
import type { Executor } from '../../platform/db/db';
import { enqueueNotification } from '../../platform/notify/enqueue';
import { namesMatch, scanAadhaar, type AadhaarScan } from '../../platform/ocr';
import { signedDocumentUrl } from '../../platform/storage/cloudinary';
import { defineTask } from '../../platform/tasks/types';
import { audit } from '../admin/repository';

const FETCH_TIMEOUT_MS = 15_000;
const OCR_TIMEOUT_MS = 40_000;
/** Uploads are capped well below this; anything larger is not an ID photo. */
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

async function download(ref: string): Promise<Buffer> {
  const { url } = await signedDocumentUrl(ref);
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`document fetch failed: HTTP ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_IMAGE_BYTES) throw new Error(`document too large for OCR: ${body.length} bytes`);
  return body;
}

function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export type IdCheck = 'passed' | 'name_mismatch' | 'duplicate' | 'unreadable';

/** Another live account already holds this ID: the very same image, or the same last four digits under the same name. */
async function heldByAnother(db: Executor, userId: string, scan: AadhaarScan | null, sha256: string): Promise<boolean> {
  const others = await db
    .selectFrom('worker_profiles')
    .select(['aadhaar_sha256', 'aadhaar_last4', 'aadhaar_name'])
    .where('user_id', '<>', userId)
    .where('deleted_at', 'is', null)
    .where(eb => (scan ? eb.or([eb('aadhaar_sha256', '=', sha256), eb('aadhaar_last4', '=', scan.last4)]) : eb('aadhaar_sha256', '=', sha256)))
    .execute();
  return others.some(other => other.aadhaar_sha256 === sha256 || (other.aadhaar_last4 === scan?.last4 && namesMatch(other.aadhaar_name, scan?.name)));
}

export function decideIdCheck(scan: AadhaarScan | null, profileName: string, duplicate: boolean): IdCheck {
  if (duplicate) return 'duplicate';
  if (!scan) return 'unreadable';
  return namesMatch(profileName, scan.name) ? 'passed' : 'name_mismatch';
}

export const aadhaarOcrTask = defineTask({
  kind: 'aadhaar_ocr',
  // Signed URL lookup and fetch (15 s), then OCR (40 s), with room to write the result.
  maxRunMs: 60_000,
  async run({ db, log, payload }) {
    const { userId, ref } = payload;
    const current = await db
      .selectFrom('worker_profiles')
      .select(['aadhaar_front_url', 'full_name'])
      .where('user_id', '=', userId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    // Replaced or deleted since the upload: the newer upload has its own task.
    if (!current || current.aadhaar_front_url !== ref) return 'done';

    const image = await download(ref);
    const sha256 = createHash('sha256').update(image).digest('hex');
    const scan = await withTimeout(scanAadhaar(image), OCR_TIMEOUT_MS, 'Aadhaar OCR');
    const check = decideIdCheck(scan, current.full_name, await heldByAnother(db, userId, scan, sha256));
    log.info({ userId, check }, 'aadhaar ID check finished');

    await db.transaction().execute(async trx => {
      // Guarded on the same document, so running twice, or after a newer upload, writes nothing wrong.
      const saved = await trx
        .updateTable('worker_profiles')
        .set({
          aadhaar_last4: scan?.last4 ?? null,
          aadhaar_name: scan?.name ?? null,
          ocr_confidence: scan?.confidence ?? null,
          ocr_verified: check === 'passed',
          aadhaar_sha256: sha256,
          id_check: check,
        })
        .where('user_id', '=', userId)
        .where('aadhaar_front_url', '=', ref)
        .returning('verification_status')
        .executeTakeFirst();
      // Only a worker still waiting is approved: an admin's decision, or a rejection to resubmit, is never overridden.
      if (check !== 'passed' || saved?.verification_status !== 'pending') return;
      await trx
        .updateTable('worker_profiles')
        .set({ verification_status: 'approved', rejection_code: null, rejection_reason: null, verified_by: null, verified_at: new Date() })
        .where('user_id', '=', userId)
        .where('verification_status', '=', 'pending')
        .execute();
      await trx.updateTable('users').set({ is_verified: true }).where('id', '=', userId).execute();
      await audit({ adminId: null, action: 'worker_id_auto_verified', targetType: 'user', targetId: userId, details: { from: 'pending', to: 'approved' } }, trx);
      await enqueueNotification(trx, { userId, template: 'account_verified', params: {} });
    });
    return 'done';
  },
});
