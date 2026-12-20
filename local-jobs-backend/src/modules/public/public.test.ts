import { describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import * as publicRepo from './repository';

useSeededDatabase();

const workerProfile = () => as('employer').get(`/api/public/workers/${IDS.W1}`);
const PRIVATE_WORKER_KEYS = ['aadhaar_number', 'aadhaar_last4', 'aadhaar_name', 'aadhaar_front_url', 'aadhaar_back_url', 'resume_url', 'address', 'date_of_birth'];

describe('GET /api/public/workers/:id (§3.2 #10, A16)', () => {
  it('shows the phone when an interview unlocks contact', async () => {
    const res = await workerProfile();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ contact_unlocked: true, phone: '9000000001', full_name: 'Ravi Kumar' });
    for (const key of PRIVATE_WORKER_KEYS) expect(res.body.data).not.toHaveProperty(key);
    expect(JSON.stringify(res.body.data)).not.toContain('cld:');
  });

  it('hides the phone when the employer is related but contact is still locked', async () => {
    await db.updateTable('scheduled_interviews').set({ status: 'cancelled' }).where('id', '=', IDS.I1).execute();
    const res = await workerProfile();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ contact_unlocked: false, phone: null, contact_phone: null });
  });

  it('unlocks through an approved connection', async () => {
    await db.updateTable('scheduled_interviews').set({ status: 'cancelled' }).where('id', '=', IDS.I1).execute();
    await db.updateTable('connections').set({ status: 'approved' }).where('id', '=', IDS.C1).execute();
    expect((await workerProfile()).body.data).toMatchObject({ contact_unlocked: true, phone: '9000000001' });
  });

  it('refuses an employer whose only link is a pending application elsewhere', async () => {
    const res = await as('otherEmployer').get(`/api/public/workers/${IDS.W1}`);
    expect(res.status).toBe(403);
  });

  it('does not count another employer’s shortlist as a relationship', async () => {
    await db.updateTable('applications').set({ status: 'shortlisted' }).where('id', '=', IDS.APP2).execute();
    expect((await as('employer').get(`/api/public/workers/${IDS.W2}`)).status).toBe(403);
  });
});

describe('GET /api/public/employers/:id (§3.2 #9)', () => {
  it('returns public fields only', async () => {
    const res = await anonymous().get(`/api/public/employers/${IDS.E1}`);
    const text = JSON.stringify(res.body.data);
    for (const leak of ['9000000011', '9876500000', 'ABCDE1234F', '27ABCDE1234F1Z5', 'cld:', 'Anil Sharma', 'Plot 5']) {
      expect(text).not.toContain(leak);
    }
    expect(res.body.data.profile).toMatchObject({ business_name: 'Acme Logistics', user: { is_verified: true } });
    expect(res.body.data.activeJobs).toHaveLength(1);
  });

  it('hides unapproved and deleted employers', async () => {
    await db.updateTable('employer_profiles').set({ deleted_at: new Date() }).where('user_id', '=', IDS.E1).execute();
    expect((await anonymous().get(`/api/public/employers/${IDS.E1}`)).status).toBe(404);
  });
});

describe('public catalogue', () => {
  it('serves stats publicly from an hour-long cache (S3)', async () => {
    const first = await anonymous().get('/api/public/stats');
    await db.updateTable('jobs').set({ status: 'open' }).where('id', '=', IDS.J2).execute();
    const second = await anonymous().get('/api/public/stats');
    expect(second.body.data).toEqual(first.body.data);
  });

  it('serves salary insights at /api/public/salary-insights from SQL aggregates', async () => {
    const res = await anonymous().get('/api/public/salary-insights?city=pune');
    expect(res.body.data).toMatchObject({ sample_size: 1, min_salary: 15000, max_salary: 20000, avg_salary: 17500 });
  });

  it('lists open jobs with an employer badge and no employer id or contact', async () => {
    const res = await anonymous().get('/api/public/jobs');
    const job = res.body.data[0];
    expect(job).not.toHaveProperty('employer_id');
    expect(job).not.toHaveProperty('contact_phone');
    expect(job.employer).toHaveProperty('is_verified');
  });

  it('pages open jobs with page, limit, total and totalPages', async () => {
    const res = await anonymous().get('/api/public/jobs').query({ limit: 1 });
    const { total } = res.body.pagination;
    expect(total).toBeGreaterThan(1);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.pagination).toEqual({ page: 1, limit: 1, total, totalPages: total });
  });
});

describe('GET /api/public/jobs?keyword (landing search)', () => {
  const ids = async (keyword: string) =>
    (await anonymous().get('/api/public/jobs').query({ keyword })).body.data.map((j: { id: string }) => j.id);

  it('matches the title, description or skills, ignoring case', async () => {
    await db.updateTable('jobs').set({ title: 'Warehouse Picker', description: 'Night shift', required_skills: ['forklift'] }).where('id', '=', IDS.J1).execute();
    await db.updateTable('jobs').set({ title: 'Cook', description: 'Prepare tiffin meals', required_skills: ['cooking'] }).where('id', '=', IDS.J3).execute();
    expect(await ids('WAREHOUSE')).toEqual([IDS.J1]);
    expect(await ids('tiffin')).toEqual([IDS.J3]);
    expect(await ids('Forklift')).toEqual([IDS.J1]);
    expect(await ids('plumber')).toEqual([]);
  });

  it('matches wildcard characters literally, never as patterns', async () => {
    await db.updateTable('jobs').set({ title: 'Warehouse Picker' }).where('id', '=', IDS.J1).execute();
    expect(await ids('Ware%house')).toEqual([]);
    expect(await ids('Wareh_use')).toEqual([]);
  });
});

describe('expired jobs leave every public read (#5, wave 4)', () => {
  // J1 is E1's only open job, in Pune, with the only Pune salary.
  const expire = () => db.updateTable('jobs').set({ expiry_date: new Date(Date.now() - 60_000) }).where('id', '=', IDS.J1).execute();

  it('drops a job past expiry from its page, its employer page, stats and salary insights', async () => {
    const statsBefore = await publicRepo.stats();
    await expire();
    expect((await anonymous().get(`/api/public/jobs/${IDS.J1}`)).status).toBe(404);
    expect((await anonymous().get(`/api/public/employers/${IDS.E1}`)).body.data.activeJobs).toHaveLength(0);
    expect((await publicRepo.stats()).jobs).toBe(Number(statsBefore.jobs) - 1);
    expect((await anonymous().get('/api/public/salary-insights?city=pune')).body.data.sample_size).toBe(0);
  });

  it('keeps a job whose expiry is still ahead', async () => {
    await db.updateTable('jobs').set({ expiry_date: new Date(Date.now() + 86_400_000) }).where('id', '=', IDS.J1).execute();
    expect((await anonymous().get(`/api/public/jobs/${IDS.J1}`)).status).toBe(200);
  });
});
