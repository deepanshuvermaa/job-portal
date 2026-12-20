/**
 * Moves KYC files uploaded before private storage existed to authenticated delivery (see legacy-kyc.ts).
 *
 * Run it inside the api service, where the production variables already are
 * (for example `railway ssh --service api`):
 *
 *   npm run ops:convert-legacy-kyc             dry run: counts what would change, changes nothing
 *   npm run ops:convert-legacy-kyc -- --apply  converts; safe to run again until `found` is 0
 *
 * Take a database backup first. A file in another Cloudinary account, or one that is not an image,
 * is listed under `skipped` for a person to handle.
 */
import { v2 as cloudinary } from 'cloudinary';
import { config } from '../platform/config';
import { db } from '../platform/db/db';
import { logger } from '../platform/logger';
import { storageConfigured } from '../platform/storage/cloudinary';
import { convertLegacyKyc, type AssetMover } from './legacy-kyc';

const NOT_FOUND = 404;

/** Cloudinary-backed mover: renames the asset onto the `authenticated` delivery type in place. */
const cloudinaryMover: AssetMover = {
  async makePrivate(publicId) {
    try {
      // invalidate purges CDN copies, so the old public link stops working too.
      await cloudinary.uploader.rename(publicId, publicId, {
        type: 'upload',
        to_type: 'authenticated',
        resource_type: 'image',
        invalidate: true,
      });
      return 'moved';
    } catch (err) {
      if ((err as { http_code?: number }).http_code !== NOT_FOUND) throw err;
      // A previous run moved it but stopped before rewriting the column.
      await cloudinary.api.resource(publicId, { type: 'authenticated', resource_type: 'image' });
      return 'already-private';
    }
  },
};

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  if (!storageConfigured || !config.CLOUDINARY_CLOUD_NAME) {
    throw new Error('Cloudinary is not configured; nothing can be converted');
  }
  const report = await convertLegacyKyc(db, cloudinaryMover, { apply, cloudName: config.CLOUDINARY_CLOUD_NAME });
  logger.info({ mode: apply ? 'apply' : 'dry-run', ...report }, 'legacy KYC conversion finished');
  if (report.failed.length > 0) process.exitCode = 1;
}

main()
  .catch(err => {
    logger.fatal({ err }, 'legacy KYC conversion failed');
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
