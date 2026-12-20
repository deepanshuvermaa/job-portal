import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const signedUrl = (persona: 'worker' | 'admin' | 'employer', userId: string, kind: string) =>
  as(persona).get(`/api/documents/signed-url?user_id=${userId}&kind=${kind}`);

describe('GET /api/documents/signed-url (§3.2 #12)', () => {
  it('returns a 5-minute signed link for a private document', async () => {
    const before = Date.now();
    const res = await signedUrl('worker', IDS.W1, 'aadhaar_front');
    expect(res.status).toBe(200);
    expect(res.body.data.url).toContain('type=authenticated');
    const ttl = new Date(res.body.data.expires_at).getTime() - before;
    expect(ttl).toBeGreaterThan(290_000);
    expect(ttl).toBeLessThanOrEqual(301_000);
  });

  it('passes a legacy public URL through unchanged', async () => {
    const res = await signedUrl('admin', IDS.W1, 'aadhaar_back');
    expect(res.body.data).toEqual({ url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/legacy-aadhaar-back.png', expires_at: null });
  });

  it('lets admins see employer KYC documents and returns 404 when none is stored', async () => {
    expect((await signedUrl('admin', IDS.E1, 'pan_card')).status).toBe(200);
    expect((await signedUrl('admin', IDS.E1, 'business_license')).status).toBe(404);
  });

  it('refuses other users, including the employer the worker applied to', async () => {
    expect((await signedUrl('employer', IDS.W1, 'resume')).status).toBe(403);
  });

  it('rejects unknown document kinds', async () => {
    expect((await signedUrl('worker', IDS.W1, 'photo')).status).toBe(400);
    expect(await db.selectFrom('users').select('id').where('id', '=', IDS.W1).executeTakeFirst()).toBeDefined();
  });
});
