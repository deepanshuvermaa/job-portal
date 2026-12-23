import { describe, expect, it, vi } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { cloudinaryUploads, PNG_1PX } from '../../../test/helpers/mocks';
import { drainTasks } from '../../../test/helpers/tasks';

useSeededDatabase();

const profileOf = (userId: string) => db.selectFrom('worker_profiles').selectAll().where('user_id', '=', userId).executeTakeFirstOrThrow();
const upload = (documentType: string, file = PNG_1PX, name = 'doc.png') =>
  as('worker').post('/api/workers/upload-document').field('documentType', documentType).attach('document', file, name);

describe('worker profile (§3.2 #7)', () => {
  it('updates allowed fields and ignores moderation, rating, OCR and document fields', async () => {
    const res = await as('otherWorker').put('/api/workers/profile').send({
      bio: 'Careful cleaner',
      verification_status: 'approved',
      average_rating: 5,
      total_hires: 99,
      aadhaar_last4: '9999',
      ocr_verified: true,
      photo_url: 'https://evil.example/x.png',
      user_id: IDS.W1,
    });
    expect(res.status).toBe(200);
    const profile = await profileOf(IDS.W2);
    expect(profile).toMatchObject({ bio: 'Careful cleaner', verification_status: 'pending', aadhaar_last4: null, photo_url: null });
    expect(Number(profile.average_rating ?? 0)).toBe(0);
  });

  it('accepts the form’s empty strings as cleared values', async () => {
    const res = await as('worker').put('/api/workers/profile').send({ pincode: '', contact_phone: '', minimum_salary: '' });
    expect(res.status).toBe(200);
    expect(await profileOf(IDS.W1)).toMatchObject({ pincode: null, contact_phone: null, minimum_salary: null });
  });

  it('returns the own profile with Aadhaar last 4 only', async () => {
    const res = await as('worker').get('/api/workers/profile');
    expect(res.body.data.aadhaar_last4).toBe('0124');
    expect(res.body.data).not.toHaveProperty('aadhaar_number');
  });
});

describe('worker documents (§3.2 #12)', () => {
  it('stores Aadhaar as a private Cloudinary asset and keeps only the last 4 digits from OCR', async () => {
    await db.updateTable('worker_profiles').set({ aadhaar_last4: null }).where('user_id', '=', IDS.W1).execute();
    const res = await upload('aadhaar_front');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ url: null, ocr: 'queued' });
    expect(res.body.data.ref).toMatch(/^cld:job-platform\/workers\/user-worker-1\/aadhaar_front-/);
    expect(cloudinaryUploads.at(-1)?.type).toBe('authenticated');
    expect(JSON.stringify(res.body)).not.toMatch(/2345\s?6789\s?0124/);
    // OCR runs in the worker through the outbox (#16), reading the file back through a signed URL.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(PNG_1PX)));
    await drainTasks();
    vi.unstubAllGlobals();
    const profile = await profileOf(IDS.W1);
    expect(profile).toMatchObject({ aadhaar_front_url: res.body.data.ref, aadhaar_last4: '0124', aadhaar_number: null });
  });

  it('keeps the photo public', async () => {
    const res = await upload('photo');
    expect(res.body.data.url).toMatch(/^https:\/\//);
    expect((await profileOf(IDS.W1)).photo_url).toBe(res.body.data.url);
  });

  it('refuses unknown document types and non-image files', async () => {
    expect((await upload('verification_status')).status).toBe(400);
    expect((await upload('photo', Buffer.from('hello'), 'notes.txt')).status).toBe(400);
  });

  it('takes a PDF only for the CV, never for the photo or the Aadhaar card', async () => {
    const pdf = Buffer.from('%PDF-1.7\n%');
    const before = await profileOf(IDS.W1);
    for (const type of ['photo', 'aadhaar_front', 'aadhaar_back']) {
      const res = await upload(type, pdf, 'card.pdf');
      expect([res.status, res.body.error], type).toEqual([400, 'Please upload a photo (JPG or PNG), not a PDF']);
    }
    expect(await profileOf(IDS.W1)).toMatchObject({ photo_url: before.photo_url, aadhaar_front_url: before.aadhaar_front_url, aadhaar_back_url: before.aadhaar_back_url });
    expect((await upload('resume', pdf, 'cv.pdf')).status).toBe(200);
  });
});

describe('GET /api/employers/workers/browse (§3.2 #10, #20)', () => {
  it('returns only approved, active workers with the contract columns', async () => {
    const res = await as('employer').get('/api/employers/workers/browse');
    expect(res.body.data.map((w: { user_id: string }) => w.user_id)).toEqual([IDS.W1]);
    expect(Object.keys(res.body.data[0]).sort()).toEqual(
      ['bio', 'city', 'experience_years', 'full_name', 'joining_days', 'minimum_salary', 'photo_url', 'skills', 'state', 'user_id', 'verification_status'].sort(),
    );
    expect(res.body.pagination).toMatchObject({ total: 1, limit: 20 });
  });

  it('treats filter syntax in the search box as plain text', async () => {
    const attack = encodeURIComponent('x%,verification_status.eq.pending),or(full_name.ilike.*');
    const res = await as('employer').get(`/api/employers/workers/browse?search=${attack}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('finds by name and caps the page size at 50', async () => {
    const res = await as('employer').get('/api/employers/workers/browse?search=ravi&limit=500');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.pagination.limit).toBe(50);
  });
});

describe('saved jobs', () => {
  it('saves idempotently and lists saved jobs without contact details', async () => {
    await as('worker').post(`/api/workers/jobs/${IDS.J3}/save`);
    await as('worker').post(`/api/workers/jobs/${IDS.J3}/save`);
    const res = await as('worker').get('/api/workers/saved-jobs');
    expect(res.body.data).toHaveLength(2);
    expect(JSON.stringify(res.body.data)).not.toContain('contact_phone');
  });
});
