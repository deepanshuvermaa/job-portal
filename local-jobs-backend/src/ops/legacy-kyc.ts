/**
 * One-off conversion of KYC files uploaded before private storage existed (CONTRACTS §3).
 *
 * Those files were stored as public Cloudinary URLs, so anyone holding a link could open someone's
 * Aadhaar card. This moves each one to authenticated delivery and stores it as `cld:<public_id>`,
 * like every upload since. After that, the files are only ever served through 5-minute signed links.
 *
 * - The asset is made private first. The column is rewritten only afterwards, and only if it still
 *   holds the same URL, so a failure in between leaves a state a re-run finishes.
 * - URLs are never logged: each one is a working link to an identity document.
 */
import type { Kysely } from 'kysely';
import type { DB } from '../platform/db/database.types';

export const LEGACY_KYC_COLUMNS = {
  worker_profiles: ['aadhaar_front_url', 'aadhaar_back_url', 'resume_url'],
  employer_profiles: ['pan_card_url', 'gst_certificate_url', 'business_license_url'],
} as const;

type Table = keyof typeof LEGACY_KYC_COLUMNS;
type Column = (typeof LEGACY_KYC_COLUMNS)[Table][number];

export interface LegacyRef {
  table: Table;
  column: Column;
  rowId: string;
  url: string;
}

export interface ParsedAsset {
  cloud: string;
  publicId: string;
}

/** Makes one public image asset private. Resolves 'already-private' when a previous run did it. */
export interface AssetMover {
  makePrivate(publicId: string): Promise<'moved' | 'already-private'>;
}

export type SkipReason = 'unrecognised-url' | 'other-cloud' | 'not-an-image';

export interface ConversionReport {
  found: number;
  converted: number;
  skipped: Array<{ table: Table; column: Column; rowId: string; reason: SkipReason }>;
  failed: Array<{ table: Table; column: Column; rowId: string; error: string }>;
  changedMeanwhile: number;
}

// secure_url as the upload API returns it: …/<cloud>/<resource_type>/upload/v<version>/<public_id>.<ext>
const UPLOAD_URL = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/([a-z]+)\/upload\/(?:[^?#]*?\/)?v\d+\/([^?#]+)$/;

/** The asset behind a legacy URL, or why it cannot be converted automatically. */
export function parseLegacyUrl(url: string, cloudName: string): ParsedAsset | SkipReason {
  const match = UPLOAD_URL.exec(url);
  if (!match) return 'unrecognised-url';
  const [, cloud, resourceType, path] = match;
  if (cloud !== cloudName) return 'other-cloud';
  // Signed links are built for image assets (PDFs are images to Cloudinary); anything else is manual.
  if (resourceType !== 'image') return 'not-an-image';
  return { cloud, publicId: decodeURIComponent(path.replace(/\.[A-Za-z0-9]+$/, '')) };
}

/** Every KYC column that still holds a URL instead of a `cld:` reference, deleted rows included. */
export async function findLegacyRefs(db: Kysely<DB>): Promise<LegacyRef[]> {
  const refs: LegacyRef[] = [];
  for (const table of Object.keys(LEGACY_KYC_COLUMNS) as Table[]) {
    for (const column of LEGACY_KYC_COLUMNS[table]) {
      const rows = await db
        .selectFrom(table)
        .select(eb => [eb.ref('id').as('id'), eb.ref(column).as('url')])
        .where(column, 'like', 'http%')
        .execute();
      for (const row of rows) refs.push({ table, column, rowId: row.id, url: String(row.url) });
    }
  }
  return refs;
}

export interface ConvertOptions {
  apply: boolean;
  cloudName: string;
}

/** Converts every legacy reference (or, without `apply`, only counts what would change). */
export async function convertLegacyKyc(db: Kysely<DB>, mover: AssetMover, opts: ConvertOptions): Promise<ConversionReport> {
  const refs = await findLegacyRefs(db);
  const report: ConversionReport = { found: refs.length, converted: 0, skipped: [], failed: [], changedMeanwhile: 0 };
  for (const ref of refs) {
    const where = { table: ref.table, column: ref.column, rowId: ref.rowId };
    const asset = parseLegacyUrl(ref.url, opts.cloudName);
    if (typeof asset === 'string') {
      report.skipped.push({ ...where, reason: asset });
      continue;
    }
    if (!opts.apply) {
      report.converted += 1;
      continue;
    }
    try {
      await mover.makePrivate(asset.publicId);
      const updated = await rewrite(db, ref, `cld:${asset.publicId}`);
      if (updated) report.converted += 1;
      else report.changedMeanwhile += 1;
    } catch (err) {
      report.failed.push({ ...where, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return report;
}

/** Swap the URL for the reference, only if the row still holds that URL. */
async function rewrite(db: Kysely<DB>, ref: LegacyRef, stored: string): Promise<boolean> {
  const result = await db
    .updateTable(ref.table)
    .set({ [ref.column]: stored })
    .where('id', '=', ref.rowId)
    .where(ref.column, '=', ref.url)
    .executeTakeFirst();
  return result.numUpdatedRows > 0n;
}
