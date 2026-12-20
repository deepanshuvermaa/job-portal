/**
 * Cloudinary storage. Public media (worker photo, company logo, visiting card) get public URLs.
 * KYC documents are uploaded as `authenticated` assets, stored as `cld:<public_id>`, and only
 * ever served through short-lived signed download URLs (CONTRACTS §3).
 */
import { v2 as cloudinary, type UploadApiOptions, type UploadApiResponse } from 'cloudinary';
import { LIMITS } from '../../domain/constants';
import { config } from '../config';
import { AppError } from '../http/app-error';

const PRIVATE_PREFIX = 'cld:';
const ROOT_FOLDER = 'job-platform';

export const storageConfigured = Boolean(config.CLOUDINARY_CLOUD_NAME && config.CLOUDINARY_API_KEY && config.CLOUDINARY_API_SECRET);
if (storageConfigured) {
  cloudinary.config({
    cloud_name: config.CLOUDINARY_CLOUD_NAME,
    api_key: config.CLOUDINARY_API_KEY,
    api_secret: config.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

function requireStorage(): void {
  if (!storageConfigured) throw AppError.unavailable('File uploads are not available right now');
}

function uploadBuffer(buffer: Buffer, options: UploadApiOptions): Promise<UploadApiResponse> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error || !result) reject(error ?? new Error('Cloudinary returned no result'));
      else resolve(result);
    });
    stream.end(buffer);
  });
}

export async function uploadPublicImage(buffer: Buffer, folder: string, name: string): Promise<string> {
  requireStorage();
  const result = await uploadBuffer(buffer, {
    folder: `${ROOT_FOLDER}/${folder}`,
    public_id: name,
    resource_type: 'image',
    transformation: [{ quality: 'auto:good' }, { fetch_format: 'auto' }],
  });
  return result.secure_url;
}

/** Cloudinary files audio under its `video` resource type. The URL is public, like a profile photo. */
export async function uploadPublicAudio(buffer: Buffer, folder: string, name: string): Promise<string> {
  requireStorage();
  const result = await uploadBuffer(buffer, { folder: `${ROOT_FOLDER}/${folder}`, public_id: name, resource_type: 'video' });
  return result.secure_url;
}

/** Returns the reference to store: `cld:<public_id>`. */
export async function uploadPrivateDocument(buffer: Buffer, folder: string, name: string): Promise<string> {
  requireStorage();
  const result = await uploadBuffer(buffer, {
    folder: `${ROOT_FOLDER}/${folder}`,
    public_id: name,
    resource_type: 'image',
    type: 'authenticated',
  });
  return `${PRIVATE_PREFIX}${result.public_id}`;
}

export const isPrivateRef = (stored: string) => stored.startsWith(PRIVATE_PREFIX);

export interface SignedUrl {
  url: string;
  expires_at: string | null;
}

/** A 5-minute download link for a `cld:` reference; legacy plain URLs are returned unchanged. */
export async function signedDocumentUrl(stored: string): Promise<SignedUrl> {
  if (!isPrivateRef(stored)) return { url: stored, expires_at: null };
  requireStorage();
  const publicId = stored.slice(PRIVATE_PREFIX.length);
  // The stored reference has no extension, and the download API needs the asset's format.
  const asset = await cloudinary.api.resource(publicId, { type: 'authenticated', resource_type: 'image' });
  const expiresAt = Math.floor(Date.now() / 1000) + LIMITS.SIGNED_URL_TTL_SECONDS;
  const url = cloudinary.utils.private_download_url(publicId, String(asset.format), {
    type: 'authenticated',
    resource_type: 'image',
    expires_at: expiresAt,
  });
  return { url, expires_at: new Date(expiresAt * 1000).toISOString() };
}

/** Every kind of asset the app uploads: images (public and authenticated), plus audio/video and raw files. */
const ASSET_KINDS = [
  { resource_type: 'image', type: 'upload' },
  { resource_type: 'image', type: 'authenticated' },
  { resource_type: 'video', type: 'upload' },
  { resource_type: 'raw', type: 'upload' },
] as const;

/**
 * Deletes everything stored under `job-platform/<folder>/`, whatever its type, including files an
 * earlier upload replaced and no row references any more. The trailing slash keeps `user-1` from
 * matching `user-12`. Deleting nothing is not an error, so a retry is safe. Returns `unconfigured`
 * when Cloudinary has no credentials (local development), so the caller can skip and log.
 */
export async function deleteFolderAssets(folder: string): Promise<'deleted' | 'unconfigured'> {
  if (!storageConfigured) return 'unconfigured';
  const prefix = `${ROOT_FOLDER}/${folder}/`;
  for (const kind of ASSET_KINDS) {
    // The Admin API removes at most 1000 assets per call and reports `partial` while more remain.
    let partial = true;
    while (partial) {
      const result: { partial?: boolean } = await cloudinary.api.delete_resources_by_prefix(prefix, kind);
      partial = result.partial === true;
    }
  }
  return 'deleted';
}
