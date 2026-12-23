import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { PNG_1PX } from '../../../test/helpers/mocks';

useSeededDatabase();

const audits = (action: string) => db.selectFrom('admin_logs').select(['target_type', 'target_id', 'details']).where('action', '=', action).execute();
const entry = (overrides: Record<string, unknown> = {}) => ({ author_name: 'Test Rider', author_role: 'Delivery rider', author_company: 'Testpur', quote: 'Found work within a week of signing up.', consent: true, ...overrides });
const create = async (overrides: Record<string, unknown> = {}) => (await as('admin').post('/api/admin/testimonials').send(entry(overrides))).body.data as { id: string };

describe('testimonials', () => {
  it('needs the person to have agreed before anything is published', async () => {
    for (const consent of [undefined, false, 'yes']) {
      const res = await as('admin').post('/api/admin/testimonials').send(entry({ consent }));
      expect(res.status).toBe(400);
      expect(res.body.errors).toContainEqual({ path: 'consent', message: 'Confirm that this person agreed to be shown on the website' });
    }
  });

  it('creates, edits, hides and deletes, auditing each step', async () => {
    const res = await as('admin').post('/api/admin/testimonials').send(entry());
    expect(res.status).toBe(201);
    const { id } = res.body.data;
    expect(res.body.data).toMatchObject({ author_name: 'Test Rider', is_active: true, display_order: 0, photo_url: null });
    expect(await audits('create_testimonial')).toEqual([{ target_type: 'testimonial', target_id: id, details: { author_name: 'Test Rider', is_active: true, consent: true } }]);

    const edited = await as('admin').put(`/api/admin/testimonials/${id}`).send({ quote_hindi: 'एक हफ़्ते में काम मिल गया।', author_company: '' });
    expect(edited.body.data).toMatchObject({ quote_hindi: 'एक हफ़्ते में काम मिल गया।', author_company: null, quote: entry().quote });
    expect((await as('admin').put(`/api/admin/testimonials/${id}`).send({ is_active: false })).body.data.is_active).toBe(false);
    expect((await audits('edit_testimonial')).map(a => a.details)).toEqual([
      { changed: ['author_company', 'quote_hindi'], is_active: true },
      { changed: ['is_active'], is_active: false },
    ]);

    const list = (await as('admin').get('/api/admin/testimonials')).body.data as { id: string; is_active: boolean }[];
    expect(list.find(t => t.id === id)?.is_active).toBe(false);

    expect((await as('admin').delete(`/api/admin/testimonials/${id}`)).status).toBe(200);
    expect(await audits('delete_testimonial')).toEqual([{ target_type: 'testimonial', target_id: id, details: { author_name: 'Test Rider', had_photo: false } }]);
    expect((await as('admin').delete(`/api/admin/testimonials/${id}`)).status).toBe(404);
    expect((await as('admin').put('/api/admin/testimonials/not-a-uuid').send({ is_active: true })).status).toBe(400);
  });

  it('is the owner role only', async () => {
    const moderator = await asAdminRole('moderator');
    expect((await moderator.get('/api/admin/testimonials')).status).toBe(403);
    expect((await moderator.post('/api/admin/testimonials').send(entry())).status).toBe(403);
  });

  it('takes a JPG or PNG photo and refuses a PDF', async () => {
    const { id } = await create();
    const pdf = await as('admin').post(`/api/admin/testimonials/${id}/photo`).attach('photo', Buffer.from('%PDF-1.7\n%'), 'consent.pdf');
    expect([pdf.status, pdf.body.error]).toEqual([400, 'Please upload a photo (JPG or PNG), not a PDF']);

    const png = await as('admin').post(`/api/admin/testimonials/${id}/photo`).attach('photo', PNG_1PX, 'face.png');
    expect(png.status).toBe(200);
    expect(png.body.data.photo_url).toMatch(new RegExp(`^https://res\\.cloudinary\\.com/test-cloud/image/upload/v1/job-platform/testimonials/${id}/photo-\\d+\\.png$`));
    expect(await audits('set_testimonial_photo')).toEqual([{ target_type: 'testimonial', target_id: id, details: { photo_url: png.body.data.photo_url } }]);
  });

  it('shows only the active ones on the public site', async () => {
    await create({ author_name: 'Shown Person', display_order: 1 });
    await create({ author_name: 'Hidden Person', is_active: false });
    const names = ((await anonymous().get('/api/public/testimonials')).body.data as { author_name: string }[]).map(t => t.author_name);
    expect(names).toContain('Shown Person');
    expect(names).not.toContain('Hidden Person');
  });
});
