import { randomUUID } from 'crypto';
import { employerCompletion } from '../../domain/profile-completion';
import { inTransaction, type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { uploadPrivateDocument, uploadPublicImage } from '../../platform/storage/cloudinary';
import { audit } from '../admin/repository';
import * as repo from './repository';
import type { EmployerDocumentType, EmployerProfileInput } from './schemas';

const DOCUMENTS: Record<EmployerDocumentType, { column: repo.EmployerDocumentColumn; isPublic: boolean }> = {
  gst_certificate: { column: 'gst_certificate_url', isPublic: false },
  business_license: { column: 'business_license_url', isPublic: false },
  pan_card: { column: 'pan_card_url', isPublic: false },
  visiting_card: { column: 'visiting_card_url', isPublic: true },
  business_logo: { column: 'company_logo_url', isPublic: true },
};

/** Includes the owner's own login phone for their Account screen; public employer views never carry it. */
export async function getOwnProfile(userId: string) {
  const row = await repo.findOwnProfile(userId);
  if (!row) return null;
  const { account_phone, ...profile } = row;
  // An approved business that changed its tax ids or documents is waiting for a second look, not rejected.
  const reverification_needed = profile.verification_status === 'pending' && profile.verified_at !== null;
  return { ...profile, reverification_needed, completion: employerCompletion(profile), user: { phone: account_phone } };
}

/** What an approval vouches for: the business's tax ids and its proof documents. */
const VERIFIED_DOCUMENTS: ReadonlySet<EmployerDocumentType> = new Set(['gst_certificate', 'business_license', 'pan_card']);

/**
 * If an approved employer changed what the approval vouched for, sends them back to review in the
 * same transaction as the change, and records why. `changed` names the fields for the audit trail.
 */
async function requireReverificationIfApproved(userId: string, changed: (current: { gst_number: string | null; pan_number: string | null }) => string[], trx: Executor): Promise<void> {
  const current = await repo.lockVerificationState(userId, trx);
  if (current?.verification_status !== 'approved') return;
  const fields = changed(current);
  if (fields.length === 0) return;
  await repo.markForReverification(userId, trx);
  await audit({ adminId: null, action: 'employer_reverification_required', targetType: 'user', targetId: userId, details: { changed: fields } }, trx);
}

const differs = (next: string | null | undefined, current: string | null) => next !== undefined && (next ?? '').toUpperCase() !== (current ?? '').toUpperCase();

export async function updateOwnProfile(userId: string, input: EmployerProfileInput) {
  await inTransaction(async trx => {
    await requireReverificationIfApproved(
      userId,
      current => [...(differs(input.gst_number, current.gst_number) ? ['gst_number'] : []), ...(differs(input.pan_number, current.pan_number) ? ['pan_number'] : [])],
      trx,
    );
    await repo.updateProfile(userId, input, trx);
  });
  const profile = await repo.findOwnProfile(userId);
  return profile ? employerCompletion(profile) : null;
}

export interface UploadResult {
  document_type: EmployerDocumentType;
  url: string | null;
  ref: string | null;
}

export async function uploadDocument(userId: string, type: EmployerDocumentType, file: Buffer): Promise<UploadResult> {
  if (!(await repo.hasProfile(userId))) throw AppError.notFound('Please complete your business profile first');
  const { column, isPublic } = DOCUMENTS[type];
  const name = `${type}-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const folder = `employers/${userId}`;
  const stored = isPublic ? await uploadPublicImage(file, folder, name) : await uploadPrivateDocument(file, folder, name);
  await inTransaction(async trx => {
    if (VERIFIED_DOCUMENTS.has(type)) await requireReverificationIfApproved(userId, () => [column], trx);
    await repo.setDocument(userId, column, stored, trx);
  });
  return { document_type: type, url: isPublic ? stored : null, ref: isPublic ? null : stored };
}
