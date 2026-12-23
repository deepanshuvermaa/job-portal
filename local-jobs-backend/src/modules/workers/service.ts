import { randomUUID } from 'crypto';
import { EXPERIENCE_BAND_YEARS, LIMITS } from '../../domain/constants';
import { workerCompletion } from '../../domain/profile-completion';
import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { detectKind } from '../../platform/http/upload';
import { audit } from '../admin/repository';
import { enqueueTask } from '../../platform/tasks/enqueue';
import { uploadPrivateDocument, uploadPublicAudio, uploadPublicImage } from '../../platform/storage/cloudinary';
import * as browseRepo from './browse.repository';
import * as repo from './repository';
import { looksLikeAudio } from './voice';
import type { BrowseWorkersQuery, WorkerDocumentType, WorkerProfileInput } from './schemas';

const DOCUMENT_COLUMNS: Record<WorkerDocumentType, repo.WorkerDocumentColumn> = {
  photo: 'photo_url',
  resume: 'resume_url',
  aadhaar_front: 'aadhaar_front_url',
  aadhaar_back: 'aadhaar_back_url',
};

/** What a worker's ID approval vouches for. */
const ID_DOCUMENTS: ReadonlySet<WorkerDocumentType> = new Set(['aadhaar_front', 'aadhaar_back']);
/** Only a CV may be a PDF: the ID check reads photos, and an e-Aadhaar PDF is password-protected, so no one could open it. */
const PDF_ALLOWED: ReadonlySet<WorkerDocumentType> = new Set(['resume']);

export async function getOwnProfile(userId: string) {
  const profile = await repo.findOwnProfile(userId);
  return profile ? { ...profile, completion: workerCompletion(profile) } : null;
}

/** Employer search filters on `experience_years`, so a chosen band also sets the whole years it stands for. */
/**
 * Profiles saved before the cap may list more skills, so the rule is "never grow past it": removing always works,
 * and adding waits until the list is under the cap.
 */
async function assertSkillsWithinCap(userId: string, skills: string[] | undefined): Promise<void> {
  if (!skills || skills.length <= LIMITS.WORKER_SKILLS_MAX) return;
  const current = (await repo.findOwnProfile(userId))?.skills?.length ?? 0;
  if (skills.length > current) {
    throw AppError.validation(`You can choose only ${LIMITS.WORKER_SKILLS_MAX} kinds of work. Remove one first to add another.`);
  }
}

export async function updateOwnProfile(userId: string, input: WorkerProfileInput) {
  await assertSkillsWithinCap(userId, input.skills);
  const years = input.experience_band ? { experience_years: EXPERIENCE_BAND_YEARS[input.experience_band] } : {};
  await repo.updateProfile(userId, { ...input, ...years });
  const profile = await repo.findOwnProfile(userId);
  return profile ? workerCompletion(profile) : null;
}

/** A voice intro is public media, like the photo. Clearing it only unlinks the clip. */
export async function setVoiceIntro(userId: string, file: Buffer | null): Promise<string | null> {
  if (!(await repo.hasProfile(userId))) throw AppError.notFound('Please complete your profile first');
  if (file && file.length > LIMITS.VOICE_MAX_BYTES) throw AppError.validation('The voice message is too long. Keep it under 30 seconds.');
  if (file && !looksLikeAudio(file)) throw AppError.validation('Please record your voice again');
  const url = file ? await uploadPublicAudio(file, `workers/${userId}`, `voice_intro-${Date.now()}-${randomUUID().slice(0, 8)}`) : null;
  await repo.setDocument(userId, 'voice_intro_url', url);
  return url;
}

export interface UploadResult {
  document_type: WorkerDocumentType;
  /** Public URL for the photo; null for private documents. */
  url: string | null;
  /** `cld:` reference for private documents; fetch with GET /api/documents/signed-url. */
  ref: string | null;
  ocr: 'queued' | null;
}

export async function uploadDocument(userId: string, type: WorkerDocumentType, file: Buffer): Promise<UploadResult> {
  if (!(await repo.hasProfile(userId))) throw AppError.notFound('Please complete your profile first');
  if (!PDF_ALLOWED.has(type) && detectKind(file) === 'pdf') throw AppError.validation('Please upload a photo (JPG or PNG), not a PDF');
  const name = `${type}-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const folder = `workers/${userId}`;
  const isPublic = type === 'photo';
  const stored = isPublic ? await uploadPublicImage(file, folder, name) : await uploadPrivateDocument(file, folder, name);
  const column = DOCUMENT_COLUMNS[type];
  const runOcr = type === 'aadhaar_front';
  await inTransaction(async trx => {
    // The approval vouched for these papers; new ones need a new look (#13).
    if (ID_DOCUMENTS.has(type) && (await repo.requireReverificationIfApproved(userId, trx))) {
      await audit({ adminId: null, action: 'worker_reverification_required', targetType: 'user', targetId: userId, details: { changed: [column] } }, trx);
    }
    await repo.setDocument(userId, column, stored, trx);
    if (runOcr) {
      // The last result was about the old photo: until this one is read, no check has finished.
      await repo.updateProfile(userId, { id_check: null, ocr_verified: false }, trx);
      // Read by the worker process, not here (#16): it fetches the private file through a signed URL.
      await enqueueTask(trx, 'aadhaar_ocr', { userId, ref: stored }, { dedupeKey: stored });
    }
  });

  return { document_type: type, url: isPublic ? stored : null, ref: isPublic ? null : stored, ocr: runOcr ? 'queued' : null };
}

export async function browseApprovedWorkers(query: BrowseWorkersQuery) {
  const { page, limit, ...filters } = query;
  const { rows, total } = await browseRepo.browseApproved(filters, { page, limit });
  return { rows, page: { page, limit, total } };
}
