/**
 * Aadhaar OCR as a background task (#16). The upload stores the file and enqueues `aadhaar_ocr` in the
 * same transaction; the worker process runs this handler. It reads the private file through a short-lived
 * signed URL, so the image never sits in the API's memory or in the task payload, and keeps only the last
 * four digits and the printed name (CONTRACTS §3).
 */
import { scanAadhaar } from '../../platform/ocr';
import { signedDocumentUrl } from '../../platform/storage/cloudinary';
import { defineTask } from '../../platform/tasks/types';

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

export const aadhaarOcrTask = defineTask({
  kind: 'aadhaar_ocr',
  // Signed URL lookup and fetch (15 s), then OCR (40 s), with room to write the result.
  maxRunMs: 60_000,
  async run({ db, log, payload }) {
    const current = await db
      .selectFrom('worker_profiles')
      .select('aadhaar_front_url')
      .where('user_id', '=', payload.userId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    // Replaced or deleted since the upload: the newer upload has its own task.
    if (current?.aadhaar_front_url !== payload.ref) return 'done';

    const image = await download(payload.ref);
    const scan = await withTimeout(scanAadhaar(image), OCR_TIMEOUT_MS, 'Aadhaar OCR');
    if (!scan) {
      log.info({ userId: payload.userId }, 'aadhaar OCR found no valid number');
      return 'done';
    }
    // Guarded on the same document, so running twice, or after a newer upload, writes nothing wrong.
    await db
      .updateTable('worker_profiles')
      .set({ aadhaar_last4: scan.last4, aadhaar_name: scan.name, ocr_confidence: scan.confidence, ocr_verified: scan.confidence > 80 })
      .where('user_id', '=', payload.userId)
      .where('aadhaar_front_url', '=', payload.ref)
      .execute();
    return 'done';
  },
});
