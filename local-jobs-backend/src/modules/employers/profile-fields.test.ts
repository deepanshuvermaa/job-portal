import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { PNG_1PX } from '../../../test/helpers/mocks';

useSeededDatabase();

const profileOf = (userId: string) => db.selectFrom('employer_profiles').selectAll().where('user_id', '=', userId).executeTakeFirstOrThrow();
const save = (body: Record<string, unknown>) => as('employer').put('/api/employers/profile').send(body);

describe('employer profile fields', () => {
  it('stores the tax ids in canonical form, and the address, locality and pincode', async () => {
    const res = await save({ gst_number: ' 29abcde1234f1z5 ', pan_number: 'abcde1234f', address: '4 Camp Road', locality: 'Camp', pincode: '411001' });
    expect(res.status).toBe(200);
    expect(await profileOf(IDS.E1)).toMatchObject({ gst_number: '29ABCDE1234F1Z5', pan_number: 'ABCDE1234F', address: '4 Camp Road', locality: 'Camp', pincode: '411001' });
  });

  it.each([
    ['gst_number', '29ABCDE1234F1Z'],
    ['gst_number', '29ABCDE1234F1Z5X'],
    ['pan_number', 'ABCDE12345'],
    ['pan_number', 'abcd1234f'],
    ['pincode', '41100'],
    ['pincode', '4110011'],
    ['pincode', '41100a'],
    ['locality', 'x'.repeat(101)],
  ])('refuses %s "%s" and changes nothing', async (field, value) => {
    const before = await profileOf(IDS.E1);
    expect((await save({ [field]: value })).status).toBe(400);
    expect(await profileOf(IDS.E1)).toEqual(before);
  });

  it('clears the optional fields when sent blank', async () => {
    await save({ locality: 'Camp', pincode: '411001' });
    await save({ locality: '', pincode: '' });
    expect(await profileOf(IDS.E1)).toMatchObject({ locality: null, pincode: null });
  });

  it('returns completion with the profile and with every save', async () => {
    const before = await as('employer').get('/api/employers/profile');
    expect(before.body.data.completion).toEqual({ percent: 95, missing: ['locality'] });
    const saved = await save({ locality: 'Hinjewadi', description: '' });
    expect(saved.body.data.completion).toEqual({ percent: 95, missing: ['description'] });
    const beta = await as('otherEmployer').get('/api/employers/profile');
    expect(beta.body.data.completion.percent).toBe(45);
    expect(beta.body.data.completion.missing).toEqual(['address', 'pincode', 'locality', 'business_proof', 'logo', 'description']);
  });

  it('counts an uploaded business proof and logo', async () => {
    const upload = (documentType: string) =>
      as('otherEmployer').post('/api/employers/upload-document').field('documentType', documentType).attach('document', PNG_1PX, 'doc.png');
    await upload('business_license');
    await upload('business_logo');
    const beta = await as('otherEmployer').get('/api/employers/profile');
    expect(beta.body.data.completion).toEqual({ percent: 70, missing: ['address', 'pincode', 'locality', 'description'] });
  });
});
