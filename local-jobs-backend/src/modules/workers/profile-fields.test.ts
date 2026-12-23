import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { cloudinaryUploads } from '../../../test/helpers/mocks';

useSeededDatabase();

const profileOf = (userId: string) => db.selectFrom('worker_profiles').selectAll().where('user_id', '=', userId).executeTakeFirstOrThrow();
const save = (body: Record<string, unknown>, persona: 'worker' | 'otherWorker' = 'worker') => as(persona).put('/api/workers/profile').send(body);

/** A few bytes that carry the WebM (EBML) signature, which is what a Chrome recording starts with. */
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2048, 1)]);
const voice = (file: Buffer, name = 'intro.webm', type = 'audio/webm;codecs=opus') =>
  as('worker').post('/api/workers/voice-intro').attach('audio', file, { filename: name, contentType: type });

describe('worker profile completion fields', () => {
  it('stores each chip field and keeps experience_years in step with the band', async () => {
    const res = await save({
      experience_band: '3_5',
      minimum_salary: 18000,
      joining_days: '15',
      shift: 'night',
      languages: ['hi', 'mr', 'hi'],
      locality: ' Kothrud ',
    });
    expect(res.status).toBe(200);
    expect(await profileOf(IDS.W1)).toMatchObject({
      experience_band: '3_5',
      experience_years: 3,
      minimum_salary: 18000,
      joining_days: '15',
      shift: 'night',
      languages: ['hi', 'mr'],
      locality: 'Kothrud',
    });
  });

  it.each([
    ['fresher', 0],
    ['under_1', 0],
    ['1_3', 1],
    ['5_plus', 5],
  ])('maps the %s band to %i whole years for employer search', async (band, years) => {
    await save({ experience_band: band });
    expect(await profileOf(IDS.W1)).toMatchObject({ experience_band: band, experience_years: years });
  });

  it('clears a field when it is sent blank and leaves the others alone', async () => {
    await save({ shift: 'day', locality: 'Camp' });
    await save({ shift: '', locality: '' });
    expect(await profileOf(IDS.W1)).toMatchObject({ shift: null, locality: null, minimum_salary: 15000 });
  });

  it.each([
    ['experience_band', 'ten_years'],
    ['shift', 'evening'],
    ['joining_days', 'tomorrow'],
    ['languages', ['hi', 'klingon']],
    ['locality', 'x'.repeat(101)],
    ['minimum_salary', -5],
  ])('refuses an invalid %s', async (field, value) => {
    const before = await profileOf(IDS.W1);
    expect((await save({ [field]: value })).status).toBe(400);
    expect(await profileOf(IDS.W1)).toEqual(before);
  });

  it('ignores experience_years, which only the band sets', async () => {
    await save({ experience_years: 40 });
    expect((await profileOf(IDS.W1)).experience_years).toBe(3);
  });

  it('returns completion with the profile and with every save', async () => {
    const before = await as('worker').get('/api/workers/profile');
    expect(before.body.data.completion).toEqual({ percent: 80, missing: ['shift', 'languages', 'locality', 'voice_intro'] });
    const saved = await save({ shift: 'day', languages: ['hi'] });
    expect(saved.body.data.completion).toEqual({ percent: 90, missing: ['locality', 'voice_intro'] });
    const sparse = await as('otherWorker').get('/api/workers/profile');
    expect(sparse.body.data.completion).toEqual({ percent: 50, missing: ['photo', 'joining', 'shift', 'languages', 'locality', 'id_document', 'voice_intro'] });
  });
});

describe('worker voice intro', () => {
  it('uploads a recording as public audio and shows it on the profile and in completion', async () => {
    const res = await voice(WEBM);
    expect(res.status).toBe(200);
    expect(res.body.data.url).toMatch(/^https:\/\/res\.cloudinary\.com\/.*\/job-platform\/workers\/user-worker-1\/voice_intro-/);
    expect(cloudinaryUploads.at(-1)).toMatchObject({ resource_type: 'video' });
    expect(cloudinaryUploads.at(-1)?.type).toBeUndefined();
    const profile = await as('worker').get('/api/workers/profile');
    expect(profile.body.data.voice_intro_url).toBe(res.body.data.url);
    expect(profile.body.data.completion.missing).not.toContain('voice_intro');
  });

  it('accepts Safari-style MP4 audio', async () => {
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypM4A '), Buffer.alloc(512)]);
    expect((await voice(mp4, 'intro.m4a', 'audio/mp4')).status).toBe(200);
  });

  it('refuses a clip over 1 MB, and a larger file than the upload cap', async () => {
    const tooLong = await voice(Buffer.concat([WEBM, Buffer.alloc(1024 * 1024)]));
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toMatch(/30 seconds/);
    expect((await voice(Buffer.concat([WEBM, Buffer.alloc(6 * 1024 * 1024)]))).status).toBe(400);
    expect((await profileOf(IDS.W1)).voice_intro_url).toBeNull();
  });

  it('refuses non-audio files and audio that only claims to be', async () => {
    expect((await voice(Buffer.from('hello'), 'intro.txt', 'text/plain')).status).toBe(400);
    expect((await voice(Buffer.from('<script>alert(1)</script>'), 'intro.webm', 'audio/webm')).status).toBe(400);
    expect((await as('worker').post('/api/workers/voice-intro')).status).toBe(400);
    expect((await profileOf(IDS.W1)).voice_intro_url).toBeNull();
  });

  it('removes the intro', async () => {
    await voice(WEBM);
    const res = await as('worker').delete('/api/workers/voice-intro');
    expect(res.status).toBe(200);
    expect((await profileOf(IDS.W1)).voice_intro_url).toBeNull();
  });
});
