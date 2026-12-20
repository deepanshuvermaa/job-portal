import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, PHONES } from '../../../test/helpers/fixtures';
import { cloudinaryUploads, PNG_1PX } from '../../../test/helpers/mocks';

useSeededDatabase();

const profileOf = (userId: string) => db.selectFrom('employer_profiles').selectAll().where('user_id', '=', userId).executeTakeFirstOrThrow();

describe('employer profile (§3.2 #7)', () => {
  it('ignores verification, auto-approval and rating fields', async () => {
    await db.updateTable('employer_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.E2).execute();
    const res = await as('otherEmployer').put('/api/employers/profile').send({
      description: 'Fresh food',
      verification_status: 'approved',
      auto_approve_jobs: true,
      average_rating: 5,
    });
    expect(res.status).toBe(200);
    expect(await profileOf(IDS.E2)).toMatchObject({ description: 'Fresh food', verification_status: 'pending', auto_approve_jobs: false });
  });

  it('returns the owner’s own login phone with their profile, for the Account screen', async () => {
    const res = await as('employer').get('/api/employers/profile');
    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual({ phone: PHONES.E1 });
    expect(res.body.data.user_id).toBe(IDS.E1);
  });

  it('validates GSTIN and PAN formats', async () => {
    expect((await as('employer').put('/api/employers/profile').send({ pan_number: 'NOT-A-PAN' })).status).toBe(400);
  });
});

describe('GSTIN is optional, and checked when given (E-19)', () => {
  const put = (gst_number: string) => as('employer').put('/api/employers/profile').send({ gst_number });

  it.each(['ABCDEFGHIJKLMNO', '111111111111111', '27ABCDE1234F1X5', '27ABCDE1234F0Z5'])('refuses %s', async value => {
    const res = await put(value);
    expect([res.status, res.body.code]).toEqual([400, 'VALIDATION_ERROR']);
    expect(res.body.errors[0]).toMatchObject({ path: 'gst_number' });
  });

  it('stores a valid GSTIN upper-cased, and accepts none at all', async () => {
    expect((await put('29abcde1234f1z5')).status).toBe(200);
    expect((await profileOf(IDS.E1)).gst_number).toBe('29ABCDE1234F1Z5');
    expect((await put('')).status).toBe(200);
    expect((await profileOf(IDS.E1)).gst_number).toBeNull();
  });
});

describe('the state follows the city (E-23)', () => {
  it('sets the state when a city is saved, and again when the city changes', async () => {
    await db.updateTable('employer_profiles').set({ state: null }).where('user_id', '=', IDS.E1).execute();
    await as('employer').put('/api/employers/profile').send({ city: 'Indore' });
    expect(await profileOf(IDS.E1)).toMatchObject({ city: 'Indore', state: 'Madhya Pradesh' });
    await as('employer').put('/api/employers/profile').send({ city: 'Pune' });
    expect((await profileOf(IDS.E1)).state).toBe('Maharashtra');
  });

  it('keeps the state for a city we do not know, and respects a state sent with the city', async () => {
    await as('employer').put('/api/employers/profile').send({ city: 'Nowhereville' });
    expect((await profileOf(IDS.E1)).state).toBe('Maharashtra');
    await as('employer').put('/api/employers/profile').send({ city: 'Indore', state: 'Gujarat' });
    expect((await profileOf(IDS.E1)).state).toBe('Gujarat');
  });

  it('fills the state for a new profile that sent only a city', async () => {
    await db.deleteFrom('employer_profiles').where('user_id', '=', IDS.E2).execute();
    await db.insertInto('employer_profiles').values({ user_id: IDS.E2, business_name: 'Chai Point', city: 'Bhopal' }).execute();
    expect((await profileOf(IDS.E2)).state).toBe('Madhya Pradesh');
  });
});

describe('employer documents (§3.2 #12)', () => {
  const upload = (documentType: string) =>
    as('employer').post('/api/employers/upload-document').field('documentType', documentType).attach('document', PNG_1PX, 'doc.png');

  it('uploads the PAN card privately and stores a cld: reference', async () => {
    const res = await upload('pan_card');
    expect(res.body.data.url).toBeNull();
    expect(cloudinaryUploads.at(-1)?.type).toBe('authenticated');
    expect((await profileOf(IDS.E1)).pan_card_url).toBe(res.body.data.ref);
  });

  it('keeps the logo public', async () => {
    const res = await upload('business_logo');
    expect((await profileOf(IDS.E1)).company_logo_url).toBe(res.body.data.url);
  });
});

describe('re-verification after an approved employer changes what was approved', () => {
  const upload = (documentType: string) =>
    as('employer').post('/api/employers/upload-document').field('documentType', documentType).attach('document', PNG_1PX, 'doc.png');
  const state = () => db.selectFrom('employer_profiles').select(['verification_status', 'gst_number']).where('user_id', '=', IDS.E1).executeTakeFirstOrThrow();
  const trail = () => db.selectFrom('admin_logs').select(['admin_id', 'details']).where('action', '=', 'employer_reverification_required').execute();

  it('sends an approved employer back to pending when the GSTIN changes, and records why', async () => {
    expect((await state()).verification_status).toBe('approved');
    const res = await as('employer').put('/api/employers/profile').send({ gst_number: '29ABCDE1234F1Z5' });
    expect(res.status).toBe(200);
    expect(await state()).toEqual({ verification_status: 'pending', gst_number: '29ABCDE1234F1Z5' });
    expect(await trail()).toEqual([{ admin_id: null, details: { changed: ['gst_number'] } }]);
    const profile = await as('employer').get('/api/employers/profile');
    expect(profile.body.data).toMatchObject({ verification_status: 'pending', reverification_needed: true });
    const account = await db.selectFrom('users').select('is_verified').where('id', '=', IDS.E1).executeTakeFirstOrThrow();
    expect(account.is_verified).toBe(false);
  });

  it('does the same for a PAN change and for a business document upload', async () => {
    await as('employer').put('/api/employers/profile').send({ pan_number: 'ZZZZZ9999Z' });
    expect((await state()).verification_status).toBe('pending');
    await db.updateTable('employer_profiles').set({ verification_status: 'approved' }).where('user_id', '=', IDS.E1).execute();
    expect((await upload('gst_certificate')).status).toBe(200);
    expect((await state()).verification_status).toBe('pending');
  });

  it('leaves the approval alone for edits that do not change what was verified', async () => {
    await as('employer').put('/api/employers/profile').send({ description: 'New menu', gst_number: '27ABCDE1234F1Z5' });
    await upload('business_logo');
    expect((await state()).verification_status).toBe('approved');
    expect(await trail()).toEqual([]);
  });

  it('does not touch an employer who is not approved', async () => {
    await db.updateTable('employer_profiles').set({ verification_status: 'rejected' }).where('user_id', '=', IDS.E1).execute();
    await as('employer').put('/api/employers/profile').send({ gst_number: '29ABCDE1234F1Z5' });
    expect((await state()).verification_status).toBe('rejected');
  });
});
