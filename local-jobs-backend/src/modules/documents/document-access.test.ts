import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const auditRows = (action: string) =>
  db.selectFrom('admin_logs').select(['admin_id', 'target_user_id', 'details']).where('action', '=', action).execute();

describe('#3: who may open someone else’s private documents', () => {
  it('refuses an admin whose role cannot decide verification (support)', async () => {
    const support = await asAdminRole('support');
    expect((await support.get(`/api/documents/signed-url?user_id=${IDS.W1}&kind=aadhaar_front`)).status).toBe(403);
  });

  it('refuses an admin account with no role at all', async () => {
    await db.deleteFrom('admin_roles').where('user_id', '=', IDS.A1).execute();
    expect((await as('admin').get(`/api/documents/signed-url?user_id=${IDS.W1}&kind=aadhaar_front`)).status).toBe(403);
  });

  it('lets a moderator open it and writes an audit row naming who, whose and which document', async () => {
    const mod = await asAdminRole('moderator');
    expect((await mod.get(`/api/documents/signed-url?user_id=${IDS.W1}&kind=aadhaar_front`)).status).toBe(200);
    expect(await auditRows('document_viewed')).toEqual([
      { admin_id: mod.id, target_user_id: IDS.W1, details: { kind: 'aadhaar_front' } },
    ]);
  });

  it('does not audit an owner opening their own document', async () => {
    expect((await as('worker').get(`/api/documents/signed-url?user_id=${IDS.W1}&kind=aadhaar_front`)).status).toBe(200);
    expect(await auditRows('document_viewed')).toEqual([]);
  });
});
