import { describe, expect, it } from 'vitest';
import { as, db, settled, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { PNG_1PX } from '../../../test/helpers/mocks';

useSeededDatabase();

const upload = (documentType: string) =>
  as('worker').post('/api/workers/upload-document').field('documentType', documentType).attach('document', PNG_1PX, 'doc.png');
const state = async () => ({
  profile: await db.selectFrom('worker_profiles').select(['verification_status', 'verified_at']).where('user_id', '=', IDS.W1).executeTakeFirstOrThrow(),
  user: await db.selectFrom('users').select('is_verified').where('id', '=', IDS.W1).executeTakeFirstOrThrow(),
  audits: await db.selectFrom('admin_logs').select(['admin_id', 'details']).where('action', '=', 'worker_reverification_required').execute(),
});

describe('#13: an approved worker who replaces an ID document goes back to the ID check', () => {
  it.each(['aadhaar_front', 'aadhaar_back'])('%s', async kind => {
    await db.updateTable('users').set({ is_verified: true }).where('id', '=', IDS.W1).execute();
    expect((await upload(kind)).status).toBe(200);
    await settled();
    const after = await state();
    expect(after.profile.verification_status).toBe('pending');
    // Kept so the reviewer sees a re-check, not a first review (as for employers).
    expect(after.profile.verified_at).not.toBeNull();
    expect(after.user.is_verified).toBe(false);
    expect(after.audits).toEqual([{ admin_id: null, details: { changed: [`${kind}_url`] } }]);
  });

  it('leaves the approval alone for a photo or a resume', async () => {
    for (const kind of ['photo', 'resume']) expect((await upload(kind)).status).toBe(200);
    expect((await state()).profile.verification_status).toBe('approved');
    expect((await state()).audits).toEqual([]);
  });

  it('does nothing extra for a worker who is not approved yet', async () => {
    await db.updateTable('worker_profiles').set({ verification_status: 'rejected' }).where('user_id', '=', IDS.W1).execute();
    expect((await upload('aadhaar_front')).status).toBe(200);
    expect((await state()).profile.verification_status).toBe('rejected');
    expect((await state()).audits).toEqual([]);
  });
});
