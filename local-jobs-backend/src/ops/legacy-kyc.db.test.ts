import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, useSeededDatabase } from '../../test/helpers/db-test';
import { IDS } from '../../test/helpers/fixtures';
import { convertLegacyKyc, parseLegacyUrl, type AssetMover } from './legacy-kyc';

const CLOUD = 'localjobs';
const url = (path: string, cloud = CLOUD, kind = 'image') => `https://res.cloudinary.com/${cloud}/${kind}/upload/v1712345678/${path}`;

useSeededDatabase();

function fakeMover(fail: string[] = []): AssetMover & { moved: string[] } {
  const moved: string[] = [];
  return {
    moved,
    makePrivate: vi.fn(async (publicId: string) => {
      if (fail.includes(publicId)) throw new Error('cloudinary 500');
      moved.push(publicId);
      return 'moved' as const;
    }),
  };
}

const worker = () =>
  db.selectFrom('worker_profiles').select(['aadhaar_front_url', 'aadhaar_back_url', 'resume_url']).where('user_id', '=', IDS.W1).executeTakeFirstOrThrow();
const employer = () =>
  db.selectFrom('employer_profiles').select(['pan_card_url', 'gst_certificate_url']).where('user_id', '=', IDS.E1).executeTakeFirstOrThrow();

beforeEach(async () => {
  await db
    .updateTable('worker_profiles')
    .set({
      aadhaar_front_url: url('job-platform/aadhaar/w1-front.jpg'),
      aadhaar_back_url: 'cld:job-platform/aadhaar/w1-back',
      resume_url: url('job-platform/resume/w1.pdf', 'someone-else'),
    })
    .where('user_id', '=', IDS.W1)
    .execute();
  await db
    .updateTable('employer_profiles')
    .set({ pan_card_url: url('job-platform/pan/e1.png'), gst_certificate_url: 'https://example.com/gst.pdf' })
    .where('user_id', '=', IDS.E1)
    .execute();
});

describe('parseLegacyUrl', () => {
  it('reads the public id without the extension', () => {
    expect(parseLegacyUrl(url('job-platform/kyc_docs/a%20b.jpg'), CLOUD)).toEqual({ cloud: CLOUD, publicId: 'job-platform/kyc_docs/a b' });
  });

  it('names why a URL cannot be converted', () => {
    expect(parseLegacyUrl('https://example.com/x.jpg', CLOUD)).toBe('unrecognised-url');
    expect(parseLegacyUrl(url('x.jpg', 'other'), CLOUD)).toBe('other-cloud');
    expect(parseLegacyUrl(url('x.docx', CLOUD, 'raw'), CLOUD)).toBe('not-an-image');
  });
});

describe('convertLegacyKyc', () => {
  it('changes nothing in a dry run', async () => {
    const mover = fakeMover();
    const report = await convertLegacyKyc(db, mover, { apply: false, cloudName: CLOUD });
    expect(report).toMatchObject({ found: 4, converted: 2, failed: [] });
    expect(report.skipped.map(s => s.reason).sort()).toEqual(['other-cloud', 'unrecognised-url']);
    expect(mover.makePrivate).not.toHaveBeenCalled();
    expect((await worker()).aadhaar_front_url).toMatch(/^https:/);
  });

  it('makes each asset private, then stores the reference; other rows are left alone', async () => {
    const mover = fakeMover();
    const report = await convertLegacyKyc(db, mover, { apply: true, cloudName: CLOUD });
    expect(report.converted).toBe(2);
    expect(mover.moved.sort()).toEqual(['job-platform/aadhaar/w1-front', 'job-platform/pan/e1']);
    expect(await worker()).toEqual({
      aadhaar_front_url: 'cld:job-platform/aadhaar/w1-front',
      aadhaar_back_url: 'cld:job-platform/aadhaar/w1-back',
      resume_url: url('job-platform/resume/w1.pdf', 'someone-else'),
    });
    expect((await employer()).pan_card_url).toBe('cld:job-platform/pan/e1');
  });

  it('keeps the URL when the provider fails, and a re-run finishes the job', async () => {
    const first = await convertLegacyKyc(db, fakeMover(['job-platform/pan/e1']), { apply: true, cloudName: CLOUD });
    expect(first.failed).toEqual([expect.objectContaining({ table: 'employer_profiles', column: 'pan_card_url' })]);
    expect((await employer()).pan_card_url).toMatch(/^https:/);

    const again = fakeMover();
    const second = await convertLegacyKyc(db, again, { apply: true, cloudName: CLOUD });
    expect(second).toMatchObject({ found: 3, converted: 1, failed: [] });
    expect(again.moved).toEqual(['job-platform/pan/e1']);
  });

  it('never puts a URL in its report', async () => {
    const report = await convertLegacyKyc(db, fakeMover(), { apply: true, cloudName: CLOUD });
    expect(JSON.stringify(report)).not.toMatch(/https?:\/\//);
  });
});
