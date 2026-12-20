import path from 'path';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { LIMITS } from '../../domain/constants';
import { AppError } from './app-error';

type FileKind = 'jpeg' | 'png' | 'pdf';

/** The declared extension or MIME subtype, folded to the kind it names. */
const DECLARED: Record<string, FileKind> = { jpeg: 'jpeg', jpg: 'jpeg', png: 'png', pdf: 'pdf' };

/** File signatures. The name and MIME type come from the client, so only the bytes are trusted. */
const SIGNATURES: { kind: FileKind; bytes: number[] }[] = [
  { kind: 'jpeg', bytes: [0xff, 0xd8, 0xff] },
  { kind: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { kind: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
];

export function detectKind(buffer: Buffer): FileKind | null {
  const match = SIGNATURES.find(sig => buffer.length >= sig.bytes.length && sig.bytes.every((b, i) => buffer[i] === b));
  return match?.kind ?? null;
}

const notAllowed = () => AppError.validation('Only JPG, PNG or PDF files are allowed');

const declaredKind = (file: { originalname: string; mimetype: string }): FileKind | null => {
  const ext = DECLARED[path.extname(file.originalname).toLowerCase().replace('.', '')];
  const subtype = DECLARED[file.mimetype.toLowerCase().split('/')[1] ?? ''];
  return ext && ext === subtype ? ext : null;
};

/**
 * Single-file, in-memory upload: JPEG, PNG or PDF up to 5 MB. Text fields and parts are capped too, so a
 * multipart body cannot stream unbounded fields into memory.
 */
const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITS.UPLOAD_MAX_BYTES, files: 1, fields: 10, fieldSize: 10 * 1024, parts: 12, headerPairs: 50 },
  fileFilter: (_req, file, cb) => {
    if (declaredKind(file)) cb(null, true);
    else cb(notAllowed());
  },
});

/** The bytes must be the kind the name and MIME type claim: a renamed HTML or script file is refused. */
const checkContent: RequestHandler = (req, _res, next) => {
  const file = req.file;
  if (!file) return next();
  next(detectKind(file.buffer) === declaredKind(file) ? undefined : notAllowed());
};

export const upload = {
  single: (field: string): RequestHandler[] => [parser.single(field), checkContent],
};
