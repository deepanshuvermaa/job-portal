import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { coordsOf, insertJob } from '../../../test/helpers/hire-loop';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const distance = async (a: string, b: string) => {
  const { rows } = await sql<{ km: number }>`
    select round(geo_distance_km(x.lat, x.lng, y.lat, y.lng)::numeric, 1) as km
      from cities x, cities y where x.name = ${a} and y.name = ${b}`.execute(db);
  return rows[0].km;
};

describe('cities seed', () => {
  it('loads every row of the committed CSV', async () => {
    const csv = readFileSync(path.resolve(__dirname, '../../data/cities.csv'), 'utf8').trim().split('\n').length - 1;
    const { n } = await db.selectFrom('cities').select(eb => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow();
    expect(n).toBe(csv);
  });

  it('keeps the product’s own city names, including the aliases people type', async () => {
    const rows = await db.selectFrom('cities').select('name').where('name', 'in', ['Bangalore', 'Bengaluru', 'New Delhi', 'Rajnandgaon']).execute();
    expect(rows.map(r => r.name).sort()).toEqual(['Bangalore', 'Bengaluru', 'New Delhi', 'Rajnandgaon']);
  });
});

describe('haversine on known city pairs', () => {
  it('Indore to Bhopal is the straight-line 171 km (186 km is the road)', async () => {
    expect(await distance('Indore', 'Bhopal')).toBeCloseTo(171.4, 0);
  });

  it('Delhi to Mumbai is about 1,150 km', async () => {
    expect(Math.abs((await distance('Delhi', 'Mumbai')) - 1148)).toBeLessThan(10);
  });

  it('is zero for the same point', async () => {
    expect(await distance('Pune', 'Pune')).toBe(0);
  });
});

describe('GET /api/public/cities?q=', () => {
  it('finds a city by an English prefix, biggest first', async () => {
    const res = await anonymous().get('/api/public/cities?q=indo');
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ name: 'Indore', state: 'Madhya Pradesh', name_hi: 'इन्दौर' });
  });

  it('finds a city by its Devanagari name', async () => {
    const res = await anonymous().get(`/api/public/cities?q=${encodeURIComponent('पुणे')}`);
    expect(res.body.data.map((c: { name: string }) => c.name)).toContain('Pune');
  });

  it('matches in the middle of a name too, and puts prefix matches first', async () => {
    const res = await anonymous().get('/api/public/cities?q=pur');
    const names = res.body.data.map((c: { name: string }) => c.name);
    expect(names.length).toBeGreaterThan(3);
    expect(names.length).toBeLessThanOrEqual(10);
    expect(names[0].toLowerCase().startsWith('pur')).toBe(true);
  });

  it('returns the biggest cities with no query and treats wildcards as plain text', async () => {
    const top = await anonymous().get('/api/public/cities');
    expect(top.body.data[0].name).toBe('Mumbai');
    // An underscore is not a one-letter wildcard: "Pu_ne" does not find Pune.
    expect((await anonymous().get('/api/public/cities?q=Pu_ne')).body.data).toEqual([]);
  });
});

describe('coordinates follow the city', () => {
  it('fills a job’s and a worker’s coordinates from their city on write', async () => {
    await insertJob('geo-job', 'Indore', { state: 'Madhya Pradesh' });
    expect(await coordsOf('jobs', 'geo-job')).toEqual({ latitude: 22.71792, longitude: 75.8333 });
    expect(await coordsOf('worker_profiles', IDS.W1)).toMatchObject({ latitude: 18.51957, longitude: 73.85535 });
  });

  it('moves them when the city changes through the API, and clears them for an unknown city', async () => {
    await as('worker').put('/api/workers/profile').send({ city: 'Bhopal', state: 'Madhya Pradesh' });
    expect(await coordsOf('worker_profiles', IDS.W1)).toEqual({ latitude: 23.25469, longitude: 77.40289 });
    await as('worker').put('/api/workers/profile').send({ city: 'Nowheresville' });
    expect(await coordsOf('worker_profiles', IDS.W1)).toEqual({ latitude: null, longitude: null });
  });

  it('prefers the same-state city when two share a name', async () => {
    const { rows } = await sql<{ name: string; n: number }>`select name, count(*)::int as n from cities group by name having count(*) > 1 limit 1`.execute(db);
    if (rows.length === 0) return;
    const twin = await db.selectFrom('cities').select(['state', 'lat']).where('name', '=', rows[0].name).orderBy('population').executeTakeFirstOrThrow();
    await insertJob('twin-job', rows[0].name, { state: twin.state });
    expect((await coordsOf('jobs', 'twin-job')).latitude).toBe(twin.lat);
  });
});
