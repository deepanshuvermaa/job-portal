import path from 'path';
import multer from 'multer';
import { LIMITS } from '../../domain/constants';
import { AppError } from '../../platform/http/app-error';

const ALLOWED_EXTENSIONS = new Set(['webm', 'ogg', 'm4a', 'mp4']);
const ALLOWED_SUBTYPES = new Set(['webm', 'ogg', 'mp4']);

/**
 * One in-memory audio file. Browsers label a recording `audio/webm;codecs=opus` (Chrome) or
 * `audio/mp4` (Safari). The hard size cap is multer's; the voice-intro limit is enforced in the service.
 */
export const voiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITS.UPLOAD_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace('.', '');
    const [type, subtype] = file.mimetype.split(';')[0]!.split('/');
    if (type === 'audio' && ALLOWED_SUBTYPES.has(subtype ?? '') && ALLOWED_EXTENSIONS.has(ext)) cb(null, true);
    else cb(AppError.validation('Please record your voice again'));
  },
});

/** The client's content type is only a claim, so check the container signature: WebM/Matroska, Ogg or MP4. */
export function looksLikeAudio(file: Buffer): boolean {
  const webm = file.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  const ogg = file.subarray(0, 4).toString('latin1') === 'OggS';
  const mp4 = file.subarray(4, 8).toString('latin1') === 'ftyp';
  return webm || ogg || mp4;
}
