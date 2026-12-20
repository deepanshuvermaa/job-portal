import type { PrivateDocumentKind } from '../../domain/constants';
import type { AuthUser } from '../../platform/auth/authenticate';
import { AppError } from '../../platform/http/app-error';
import { signedDocumentUrl } from '../../platform/storage/cloudinary';
import { audit } from '../admin/repository';
import { can, findAdminRole } from '../admin/permissions';
import * as employersRepo from '../employers/repository';
import * as workersRepo from '../workers/repository';

function findStored(userId: string, kind: PrivateDocumentKind): Promise<string | null> {
  switch (kind) {
    case 'aadhaar_front':
      return workersRepo.findDocument(userId, 'aadhaar_front_url');
    case 'aadhaar_back':
      return workersRepo.findDocument(userId, 'aadhaar_back_url');
    case 'resume':
      return workersRepo.findDocument(userId, 'resume_url');
    case 'pan_card':
      return employersRepo.findDocument(userId, 'pan_card_url');
    case 'gst_certificate':
      return employersRepo.findDocument(userId, 'gst_certificate_url');
    case 'business_license':
      return employersRepo.findDocument(userId, 'business_license_url');
  }
}

/**
 * A 5-minute link to a private document. Its owner may always ask; anyone else must be an admin whose role decides
 * verification (#3), because Aadhaar and KYC papers are what that decision is made on. Every such view is audited.
 */
export async function signedUrl(user: AuthUser, userId: string, kind: PrivateDocumentKind) {
  const own = user.userId === userId;
  if (!own) {
    const role = user.role === 'admin' ? await findAdminRole(user.userId) : null;
    if (!role || !can(role, 'verification.decide')) throw AppError.forbidden('You can only view your own documents');
  }
  const stored = await findStored(userId, kind);
  if (!stored) throw AppError.notFound('Document not found');
  const link = await signedDocumentUrl(stored);
  if (!own) await audit({ adminId: user.userId, action: 'document_viewed', targetType: 'user', targetId: userId, details: { kind } });
  return link;
}
