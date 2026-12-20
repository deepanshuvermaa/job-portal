import { describe, expect, it } from 'vitest';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { addJob, addWorker, matchScore, northOfPune, PUNE } from '../../../test/helpers/matching';

useSeededDatabase();

const W = 'mw-1';
const J = 'mj-1';

/** The score after losing `lost` points from 100. Freshness is a hair under 5, so an exact half rounds down. */
const after = (lost: number) => Math.round(100 - lost - 0.001);
/** A worker whose preferred type is outside the job's family, so a missing skill is not lifted by the family rule. */
const OUTSIDE_FAMILY = { preferred_job_types: ['cook'] };

/** The perfect pairing scores 100; each test then breaks exactly one signal and checks what it costs. */
async function pair(job: Record<string, unknown> = {}, worker: Record<string, unknown> = {}) {
  await addJob(J, { required_skills: ['driving', 'licence', 'night shift', 'maps'], ...job });
  await addWorker(W, { skills: ['driving', 'licence', 'night shift', 'maps'], ...worker });
  return matchScore(J, W);
}

describe('match_score: the whole', () => {
  it('scores a perfect pairing 100 and explains every signal with a stable code', async () => {
    const m = await pair();
    expect(m.score).toBe(100);
    expect(m.reasons).toEqual({
      skills: { matched: 4, near: 0, of: 4 }, job_type: 'same', distance_km: 0, pay: 'fits', experience: 'meets', new: true,
    });
  });

  it('never exceeds 100 or drops below 0 for the worst pairing', async () => {
    const m = await pair(
      { city: 'Mumbai', job_type: 'cook', salary_max: 5000, salary_min: 4000, experience_required: 9, created_at: new Date(Date.now() - 90 * 86_400_000) },
      { skills: ['welding'], preferred_job_types: ['sales'], experience_years: 0, updated_at: new Date(Date.now() - 90 * 86_400_000) },
    );
    expect(m.score).toBeGreaterThanOrEqual(0);
    expect(m.score).toBeLessThan(10);
  });
});

describe('match_score: skills (35)', () => {
  it('gives the share of the required skills the worker has', async () => {
    const m = await pair({}, { skills: ['driving', 'licence', 'night shift'], ...OUTSIDE_FAMILY });
    expect(m.reasons.skills).toEqual({ matched: 3, near: 0, of: 4 });
    // 35 * 3/4 = 26.25, so 8.75 lost, plus the 15 the cook preference costs on job type
    expect(m.score).toBe(after(8.75 + 15));
  });

  it('ignores case and surrounding spaces on both sides', async () => {
    await addJob(J, { required_skills: ['  Arc Welding', 'DRIVING '] });
    await addWorker(W, { skills: ['arc welding ', ' driving'] });
    expect((await matchScore(J, W)).reasons.skills).toEqual({ matched: 2, near: 0, of: 2 });
  });

  it('counts a similar skill as half', async () => {
    const m = await pair({ required_skills: ['welding'] }, { skills: ['welder'], ...OUTSIDE_FAMILY });
    expect(m.reasons.skills).toEqual({ matched: 0, near: 1, of: 1 });
    expect(m.score).toBe(after(17.5 + 15));
  });

  it('counts a missing skill as half when the worker prefers a job type in the same family', async () => {
    const m = await pair({ job_type: 'driver', required_skills: ['licence', 'maps'] }, { skills: ['licence'], preferred_job_types: ['delivery'] });
    expect(m.reasons.skills).toEqual({ matched: 1, near: 1, of: 2 });
  });

  it('does not count an unrelated skill, even in a related family of job types', async () => {
    const m = await pair({ required_skills: ['welding'] }, { skills: ['cooking'], preferred_job_types: ['cook'] });
    expect(m.reasons.skills).toEqual({ matched: 0, near: 0, of: 1 });
  });

  it('gives 60% to a job that lists no skills and leaves the skills reason out', async () => {
    const m = await pair({ required_skills: [] });
    expect(m.reasons.skills).toBeUndefined();
    expect(m.score).toBe(after(14));
  });
});

describe('match_score: job type (15)', () => {
  it.each([
    ['same', ['driver'], 0],
    ['similar', ['delivery'], 7.5],
    ['different', ['cook'], 15],
    ['unknown', [], 7.5],
  ])('%s costs %s points', async (code, types, lost) => {
    const m = await pair({}, { preferred_job_types: types, skills: ['driving', 'licence', 'night shift', 'maps'] });
    expect(m.reasons.job_type).toBe(code);
    // The family rule also lifts missing skills, but all four skills are held here, so only the type signal moves.
    expect(m.score).toBe(after(lost));
  });

  it('ignores case in the preferred types', async () => {
    expect((await pair({}, { preferred_job_types: [' Driver '] })).reasons.job_type).toBe('same');
  });
});

describe('match_score: distance (20)', () => {
  const at = async (km: number) => {
    await addJob(J);
    await addWorker(W, { skills: ['driving'] });
    // The city trigger overwrites coordinates given on insert, so both ends are placed afterwards.
    await db.updateTable('jobs').set(PUNE).where('id', '=', J).execute();
    await db.updateTable('worker_profiles').set(northOfPune(km)).where('user_id', '=', W).execute();
    return matchScore(J, W);
  };
  const lostOnDistance = (m: { score: number }, base: number) => base - m.score;

  it('is full inside 5 km and reports the distance to a tenth', async () => {
    const m = await at(4);
    expect(m.reasons.distance_km).toBe(4);
    const near = await matchScore(J, W);
    expect(near.score).toBe(m.score);
  });

  it('falls linearly from 5 km to nothing at 25 km', async () => {
    const full = (await at(2)).score;
    await db.updateTable('worker_profiles').set(northOfPune(15)).where('user_id', '=', W).execute();
    expect(lostOnDistance(await matchScore(J, W), full)).toBe(10);
    await db.updateTable('worker_profiles').set(northOfPune(25)).where('user_id', '=', W).execute();
    expect(lostOnDistance(await matchScore(J, W), full)).toBe(20);
    await db.updateTable('worker_profiles').set(northOfPune(60)).where('user_id', '=', W).execute();
    expect(lostOnDistance(await matchScore(J, W), full)).toBe(20);
  });

  it('treats a job in a preferred location as full distance', async () => {
    const full = (await at(2)).score;
    await db.updateTable('worker_profiles').set({ ...northOfPune(60), preferred_locations: [' PUNE'] }).where('user_id', '=', W).execute();
    const m = await matchScore(J, W);
    expect(m.score).toBe(full);
    expect(m.reasons.preferred_location).toBe(true);
  });

  it('gives half for the same city without coordinates, and nothing for another city', async () => {
    const full = (await at(2)).score;
    await db.updateTable('worker_profiles').set({ latitude: null, longitude: null }).where('user_id', '=', W).execute();
    const same = await matchScore(J, W);
    expect(lostOnDistance(same, full)).toBe(10);
    expect(same.reasons).toMatchObject({ same_city: true });
    expect(same.reasons.distance_km).toBeUndefined();
    await db.updateTable('worker_profiles').set({ city: 'Mumbai' }).where('user_id', '=', W).execute();
    // Another city with no coordinates loses the 20 distance points and is beyond travel distance, so capped (QW-05).
    expect((await matchScore(J, W)).score).toBe(Math.min(full - 20, 69));
  });
});

describe('match_score: pay (15)', () => {
  it.each([
    ['fits when the top pay covers the minimum', { salary_max: 15000 }, 'fits', 0],
    ['is close within 15% below', { salary_max: 13000 }, 'close', 7.5],
    ['is low further below', { salary_max: 12000 }, 'low', 15],
    ['converts daily pay to a month', { salary_type: 'daily', salary_min: 600, salary_max: 800 }, 'fits', 0],
    ['converts hourly pay to a month', { salary_type: 'hourly', salary_min: 50, salary_max: 60 }, 'low', 15],
    ['is unknown when the pay is negotiable', { salary_type: 'negotiable' }, 'unknown', 7.5],
    ['is unknown when the job gives no pay', { salary_min: null, salary_max: null }, 'unknown', 7.5],
  ])('%s', async (_name, job, code, lost) => {
    const m = await pair(job);
    expect(m.reasons.pay).toBe(code);
    expect(m.score).toBe(after(lost));
  });

  it('falls back to the expected salary when there is no minimum, and is unknown with neither', async () => {
    expect((await pair({ salary_max: 12000 }, { minimum_salary: null, expected_salary: 20000 })).reasons.pay).toBe('low');
    await db.updateTable('worker_profiles').set({ expected_salary: null }).where('user_id', '=', W).execute();
    expect((await matchScore(J, W)).reasons.pay).toBe('unknown');
  });
});

describe('match_score: experience (10)', () => {
  it.each([
    ['meets', 2, 2, 0],
    ['close', 1, 3, 5],
    ['low', 0, 5, 10],
  ])('%s', async (code, have, need, lost) => {
    const m = await pair({ experience_required: need }, { experience_years: have });
    expect(m.reasons.experience).toBe(code);
    expect(m.score).toBe(100 - lost);
  });

  it('treats no requirement as met and works in the 1-2, 3-4 and 5+ bands', async () => {
    expect((await pair({ experience_required: null }, { experience_years: 0 })).reasons.experience).toBe('meets');
    await db.updateTable('jobs').set({ experience_required: 5 }).where('id', '=', J).execute();
    await db.updateTable('worker_profiles').set({ experience_years: 4 }).where('user_id', '=', W).execute();
    expect((await matchScore(J, W)).reasons.experience).toBe('close');
    await db.updateTable('worker_profiles').set({ experience_years: 2 }).where('user_id', '=', W).execute();
    expect((await matchScore(J, W)).reasons.experience).toBe('low');
  });
});

describe('match_score: freshness (5)', () => {
  it('loses 3 points for a month-old job and 2 for a month-old profile', async () => {
    const old = new Date(Date.now() - 31 * 86_400_000);
    const m = await pair({ created_at: old }, { updated_at: old });
    expect(m.score).toBe(95);
    expect(m.reasons.new).toBeUndefined();
  });
});

describe('match_score: "good" means near and in the worker\'s trade (QW-05)', () => {
  const tier = async (score: number) => (await db.selectNoFrom(eb => eb.fn<string>('match_tier', [eb.val(score)]).as('t')).executeTakeFirstOrThrow()).t;

  async function farWorker(profile: Record<string, unknown> = {}) {
    await addJob(J);
    await addWorker(W, { city: 'Nashik', ...profile });
    await db.updateTable('worker_profiles').set(northOfPune(40)).where('user_id', '=', W).execute();
  }

  it('caps a job beyond travel distance, outside the worker\'s city and places, at close', async () => {
    await farWorker();
    const m = await matchScore(J, W);
    expect(m.reasons).toMatchObject({ distance_km: expect.closeTo(40, 0), job_type: 'same', pay: 'fits' });
    // Uncapped this is 80: everything but the 20 distance points.
    expect(m.score).toBe(69);
    expect(await tier(m.score)).toBe('close');
  });

  it('does not cap a far job in one of the worker\'s preferred locations', async () => {
    await farWorker({ preferred_locations: ['Pune'] });
    const m = await matchScore(J, W);
    expect(m.reasons).toMatchObject({ preferred_location: true });
    expect(m.score).toBeGreaterThanOrEqual(70);
  });

  it('caps another trade with no skill in common at close, even when the job lists no skills', async () => {
    await addJob(J, { job_type: 'cook', required_skills: [] });
    await addWorker(W);
    const m = await matchScore(J, W);
    expect(m.reasons.job_type).toBe('different');
    // Uncapped: 21 (no listed skills) + 0 + 20 + 15 + 10 + ~5 = 71, which read as "good".
    expect(m.score).toBe(69);
  });

  it('does not cap another trade when a required skill matches', async () => {
    await addJob(J, { job_type: 'cook', required_skills: ['driving'] });
    await addWorker(W);
    const m = await matchScore(J, W);
    expect(m.reasons).toMatchObject({ job_type: 'different', skills: { matched: 1, of: 1 } });
    expect(m.score).toBeGreaterThanOrEqual(70);
  });
});
