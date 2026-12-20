import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

describe('POST /api/reviews (§3.2 #18)', () => {
  it('lets an employer review a worker they hired, deriving type and application', async () => {
    const res = await as('employer').post('/api/reviews').send({ reviewee_id: IDS.W1, job_id: IDS.J4, rating: 4, review_type: 'worker_to_employer' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ review_type: 'employer_to_worker', rating: 4 });
    const row = await db.selectFrom('reviews').select('application_id').where('id', '=', res.body.data.id).executeTakeFirstOrThrow();
    expect(row.application_id).toBe(IDS.APP3);
  });

  it('refuses a review without a hire on that job', async () => {
    const shortlistedOnly = await as('employer').post('/api/reviews').send({ reviewee_id: IDS.W1, job_id: IDS.J1, rating: 1 });
    expect(shortlistedOnly.status).toBe(403);
    const stranger = await as('otherWorker').post('/api/reviews').send({ reviewee_id: IDS.E1, job_id: IDS.J4, rating: 1 });
    expect(stranger.status).toBe(403);
  });

  it('allows one review per pair and job', async () => {
    const res = await as('worker').post('/api/reviews').send({ reviewee_id: IDS.E1, job_id: IDS.J4, rating: 5 });
    expect([res.status, res.body.code]).toEqual([409, 'CONFLICT']);
  });

  it('lists reviews with names and never a phone number', async () => {
    const res = await as('worker').get(`/api/employers/${IDS.E1}/reviews`);
    expect(res.body.data[0].reviewer_profile).toEqual({ full_name: 'Ravi Kumar' });
    expect(JSON.stringify(res.body.data)).not.toContain('9000000001');
  });
});

describe('public review lists need a login and are paged (#11)', () => {
  it('refuses anonymous readers', async () => {
    expect((await anonymous().get(`/api/employers/${IDS.E1}/reviews`)).status).toBe(401);
    expect((await anonymous().get(`/api/workers/${IDS.W1}/reviews`)).status).toBe(401);
  });

  it('pages with the shared shape, newest first, default 50', async () => {
    await db.updateTable('reviews').set({ created_at: new Date('2026-01-01') }).where('id', '=', IDS.RV1).execute();
    await db
      .insertInto('reviews')
      .values({ reviewer_id: IDS.W2, reviewee_id: IDS.E1, job_id: IDS.J1, application_id: IDS.APP1, rating: 3, review_type: 'worker_to_employer' })
      .execute();
    const first = await as('otherWorker').get(`/api/employers/${IDS.E1}/reviews`).query({ limit: 1 });
    expect(first.status).toBe(200);
    expect(first.body.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(first.body.data[0].rating).toBe(3);
    const second = await as('otherWorker').get(`/api/employers/${IDS.E1}/reviews`).query({ page: 2, limit: 1 });
    expect(second.body.data.map((r: { id: string }) => r.id)).toEqual([IDS.RV1]);
    expect((await as('employer').get(`/api/workers/${IDS.W1}/reviews`)).body.pagination).toMatchObject({ page: 1, limit: 50 });
  });
});

describe('GET /api/reviews/pending', () => {
  const hiredDaysAgo = (days: number) =>
    db.updateTable('applications').set({ hired_at: new Date(Date.now() - days * 86_400_000) }).where('id', '=', IDS.APP3).execute();

  it('offers a hire for review a week later, to each side that has not reviewed', async () => {
    await db.deleteFrom('reviews').execute();
    await hiredDaysAgo(8);
    const worker = await as('worker').get('/api/reviews/pending');
    expect(worker.body.data).toEqual([
      expect.objectContaining({ application_id: IDS.APP3, job_id: IDS.J4, reviewee_id: IDS.E1, reviewee_name: 'Acme Logistics' }),
    ]);
    const employer = await as('employer').get('/api/reviews/pending');
    expect(employer.body.data[0]).toMatchObject({ reviewee_id: IDS.W1, reviewee_name: 'Ravi Kumar' });
    expect((await as('otherWorker').get('/api/reviews/pending')).body.data).toEqual([]);
  });

  it('waits for day seven and drops a hire once reviewed', async () => {
    await db.deleteFrom('reviews').execute();
    await hiredDaysAgo(3);
    expect((await as('worker').get('/api/reviews/pending')).body.data).toEqual([]);
    await hiredDaysAgo(9);
    expect((await as('worker').get('/api/reviews/pending')).body.data).toHaveLength(1);
    await db.insertInto('reviews').values({ reviewer_id: IDS.W1, reviewee_id: IDS.E1, job_id: IDS.J4, application_id: IDS.APP3, rating: 4, review_type: 'worker_to_employer' }).execute();
    expect((await as('worker').get('/api/reviews/pending')).body.data).toEqual([]);
  });
});

describe('a hidden review does not count (A-07)', () => {
  const rating = () => db.selectFrom('employer_profiles').select(['average_rating', 'total_ratings']).where('user_id', '=', IDS.E1).executeTakeFirstOrThrow();
  const addReview = (stars: number) =>
    db.insertInto('reviews').values({ reviewer_id: IDS.W2, reviewee_id: IDS.E1, job_id: IDS.J1, application_id: IDS.APP1, rating: stars, review_type: 'worker_to_employer' }).returning('id').executeTakeFirstOrThrow();

  it('recomputes on insert, hide, show and delete', async () => {
    expect(await rating()).toEqual({ average_rating: 5, total_ratings: 1 });
    const second = await addReview(1);
    expect(await rating()).toEqual({ average_rating: 3, total_ratings: 2 });
    expect((await as('admin').put(`/api/admin/reviews/${second.id}/hide`)).status).toBe(200);
    expect(await rating()).toEqual({ average_rating: 5, total_ratings: 1 });
    await as('admin').put(`/api/admin/reviews/${second.id}/show`);
    expect(await rating()).toEqual({ average_rating: 3, total_ratings: 2 });
    await db.deleteFrom('reviews').where('id', '=', second.id).execute();
    expect(await rating()).toEqual({ average_rating: 5, total_ratings: 1 });
  });

  it('goes to zero when the only review is hidden', async () => {
    await as('admin').put(`/api/admin/reviews/${IDS.RV1}/hide`);
    expect(await rating()).toEqual({ average_rating: 0, total_ratings: 0 });
  });

  it('follows a rating that is edited', async () => {
    await db.updateTable('reviews').set({ rating: 2 }).where('id', '=', IDS.RV1).execute();
    expect((await rating()).average_rating).toBe(2);
  });
});

describe('the console reviews list (A-08)', () => {
  it('lists reviews with names and a hidden flag, and filters on it', async () => {
    const all = await as('admin').get('/api/admin/reviews');
    expect(all.body.data).toEqual([expect.objectContaining({ id: IDS.RV1, rating: 5, reviewer_name: 'Ravi Kumar', reviewee_name: 'Acme Logistics', job_title: 'Loader', hidden: false })]);
    expect(JSON.stringify(all.body)).not.toContain('9000000001');
    await as('admin').put(`/api/admin/reviews/${IDS.RV1}/hide`);
    expect((await as('admin').get('/api/admin/reviews?hidden=true')).body.data).toHaveLength(1);
    expect((await as('admin').get('/api/admin/reviews?hidden=false')).body.data).toHaveLength(0);
    expect((await as('admin').get('/api/admin/reviews')).body.pagination).toMatchObject({ page: 1, total: 1 });
  });

  it('is for moderators only', async () => {
    expect((await (await asAdminRole('support')).get('/api/admin/reviews')).status).toBe(403);
    expect((await (await asAdminRole('moderator')).get('/api/admin/reviews')).status).toBe(200);
  });

  it('writes no audit row when the review is already in that state', async () => {
    await as('admin').put(`/api/admin/reviews/${IDS.RV1}/hide`);
    const second = await as('admin').put(`/api/admin/reviews/${IDS.RV1}/hide`);
    expect(second.status).toBe(200);
    expect(await db.selectFrom('admin_logs').select('action').where('target_id', '=', IDS.RV1).execute()).toEqual([{ action: 'hide_review' }]);
    expect((await as('admin').put('/api/admin/reviews/nope/hide')).status).toBe(404);
  });
});
