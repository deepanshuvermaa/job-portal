/**
 * Crawlable city, category and job pages (modules/seo): the path grammar, the copy in both languages, counts that equal
 * the public job list's totals, the HTML the server sends crawlers (escaped), robots.txt and the sitemaps.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { anonymous, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { createApp } from '../../app';
import { config } from '../../platform/config';
import { SITE_CSP } from '../../platform/http/site';
import * as copy from './copy';
import { escapeHtml, scriptJson } from './html';
import { jobPath, parseSeoPath } from './paths';
import { clearSeoCaches, type SeoPage } from './service';

type Json = Record<string, any>;

const ORIGIN = 'http://localhost:5173';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PHONE = '9876543210';
const EMAIL = 'hiring@example.test';
const XSS_SCRIPT = '</script><script>alert(1)</script>';
const XSS_IMG = '"><img src=x onerror=alert(1)>';
const PERKS_EN = '✓ Free for job seekers ✓ Employers call you directly ✓ Apply with your mobile number.';
const PERKS_HI = '✓ काम ढूँढने वालों के लिए मुफ़्त ✓ मालिक सीधे आपको कॉल करते हैं ✓ मोबाइल नंबर से आवेदन।';

type TestJob = { id: string; title: string; city: string; job_type: string; employment_type: string; location: string } & Record<string, unknown>;

const LUCKNOW = { city: 'Lucknow', state: 'Uttar Pradesh', location: 'Gomti Nagar' };
/** Four open jobs in Lucknow and two in Bengaluru, one typed "Bangalore". Ids are UUIDs, as the database makes them. */
const JOBS = {
  fresher: { ...LUCKNOW, id: uuid(1), employer_id: IDS.E1, title: 'Driver', job_type: 'driver', employment_type: 'full-time', experience_required: 0, salary_min: 12000, salary_max: 18000, salary_type: 'monthly', pincode: '226010' },
  partTime: { ...LUCKNOW, id: uuid(2), employer_id: IDS.E2, title: 'Driver', job_type: 'driver', employment_type: 'part-time', experience_required: 2, salary_min: 10000, salary_max: 14000, salary_type: 'monthly' },
  senior: { ...LUCKNOW, id: uuid(3), employer_id: IDS.E1, title: 'Senior Driver', job_type: 'driver', employment_type: 'full-time', experience_required: 1, salary_min: 15000, salary_max: 25000, salary_type: 'monthly' },
  cook: { ...LUCKNOW, id: uuid(4), employer_id: IDS.E2, title: 'Cook', job_type: 'cook', employment_type: 'daily-wage', experience_required: 0, salary_min: 600, salary_max: 600, salary_type: 'daily' },
  bangalore: { id: uuid(5), employer_id: IDS.E1, title: 'Delivery Partner', job_type: 'delivery', employment_type: 'full-time', experience_required: 1, city: 'Bangalore', state: 'Karnataka', location: 'Koramangala' },
  bengaluru: { id: uuid(6), employer_id: IDS.E2, title: 'Delivery Partner', job_type: 'delivery', employment_type: 'full-time', experience_required: 1, city: 'Bengaluru', state: 'Karnataka', location: 'Indiranagar' },
} satisfies Record<string, TestJob>;

/** The feed lists newest first, so a smaller `minutesAgo` comes earlier. */
async function addJob(job: TestJob, minutesAgo: number): Promise<void> {
  await db
    .insertInto('jobs')
    .values({
      description: `${job.title} needed in ${job.city}`,
      status: 'open',
      approved_at: new Date(),
      contact_phone: PHONE,
      contact_email: EMAIL,
      created_at: new Date(Date.now() - minutesAgo * 60_000),
      ...job,
    })
    .execute();
}

/** The page data the React pages render from. */
async function seoPage(sitePath: string): Promise<SeoPage> {
  const res = await anonymous().get('/api/public/seo/page').query({ path: sitePath });
  expect(res.status, sitePath).toBe(200);
  return res.body.data;
}

/** GET /api/public/jobs's total for a page's filter. */
async function listTotal(filter: SeoPage['filter']): Promise<number> {
  const res = await anonymous().get('/api/public/jobs').query({ ...filter });
  expect(res.status).toBe(200);
  return res.body.pagination.total;
}

const ld = (page: SeoPage) => page.jsonLd as Json[];
const count = (text: string, part: string) => text.split(part).length - 1;
const ldBlocks = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1]);
const ldTypes = (html: string) => ldBlocks(html).map(block => JSON.parse(block)['@type']);
const hreflangs = (html: string) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)" \/>/g)].map(m => [m[1], m[2]]);
const prerenderOf = (html: string) => html.slice(html.indexOf('<div id="root">'));
/** Site paths of a sitemap's <loc>s. */
const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => m[1].slice(ORIGIN.length));

describe('parseSeoPath', () => {
  const id = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

  it.each([
    ['/jobs-in-lucknow', { kind: 'listing', lang: 'en', city: 'lucknow' }],
    ['/hi/jobs-in-navi-mumbai', { kind: 'listing', lang: 'hi', city: 'navi-mumbai' }],
    ['/driver-jobs-in-lucknow', { kind: 'listing', lang: 'en', category: 'driver', city: 'lucknow' }],
    ['/hi/factory-worker-jobs-in-navi-mumbai', { kind: 'listing', lang: 'hi', category: 'factory-worker', city: 'navi-mumbai' }],
    ['/part-time-jobs-in-pune', { kind: 'listing', lang: 'en', category: 'part-time', city: 'pune' }],
    ['/fresher-jobs', { kind: 'listing', lang: 'en', category: 'fresher' }],
    ['/hi/driver-jobs', { kind: 'listing', lang: 'hi', category: 'driver' }],
    // Fits the grammar, so it is a page; the service answers it with a 404.
    ['/astronaut-jobs-in-lucknow', { kind: 'listing', lang: 'en', category: 'astronaut', city: 'lucknow' }],
    [`/job/delivery-driver-pune-${id}`, { kind: 'job', lang: 'en', jobId: id }],
    [`/hi/job/driver-lucknow-${id}`, { kind: 'job', lang: 'hi', jobId: id }],
    [`/job/${id}`, { kind: 'job', lang: 'en', jobId: id }],
  ])('%s', (sitePath, target) => {
    expect(parseSeoPath(sitePath)).toEqual(target);
  });

  it.each([
    '/',
    '/jobs',
    '/jobs/123',
    '/hi',
    '/hi/',
    '/jobs-in-',
    '/-jobs',
    '/driver2-jobs',
    '/jobs-in-Lucknow',
    '/Driver-jobs-in-lucknow',
    '/jobs-in-lucknow/',
    '/jobs-in-luck%20now',
    '/jobs-in-lucknow.xml',
    '/hi/hi/jobs-in-lucknow',
    '/en/jobs-in-lucknow',
    '/job/not-a-uuid',
    `/job/${id.toUpperCase()}`,
    `/job/${id}/apply`,
    '/worker/saved-jobs',
    `/jobs-in-${'a'.repeat(200)}`,
  ])('%s is not an SEO page', sitePath => {
    expect(parseSeoPath(sitePath)).toBeNull();
  });

  it('builds job paths from the title and city in ASCII, or the kind of work for a title without Latin letters', () => {
    expect(jobPath({ id, title: 'Delivery Driver (2-wheeler)', city: 'Navi Mumbai', job_type: 'driver' }, 'en')).toBe(`/job/delivery-driver-2-wheeler-navi-mumbai-${id}`);
    expect(jobPath({ id, title: 'ड्राइवर', city: 'Lucknow', job_type: 'driver' }, 'hi')).toBe(`/hi/job/driver-lucknow-${id}`);
    // Cut to 60 characters, without a dash left dangling at the cut.
    const long = jobPath({ id, title: 'Warehouse picker packer loader helper for the night shift x', city: 'Lucknow', job_type: 'helper' }, 'en');
    expect(long).toBe(`/job/warehouse-picker-packer-loader-helper-for-the-night-shift-x-${id}`);
    expect(parseSeoPath(long)).toEqual({ kind: 'job', lang: 'en', jobId: id });
  });
});

describe('copy', () => {
  const lucknow = { name: 'Lucknow', name_hi: 'लखनऊ' };
  const at = new Date('2026-12-22T06:30:00Z');

  it('names the count, the work and the place in both languages, without a number at zero', () => {
    expect(copy.heading('en', { city: lucknow }, 12)).toBe('12 Jobs in Lucknow');
    expect(copy.heading('hi', { city: lucknow }, 12)).toBe('लखनऊ में 12 नौकरियाँ');
    expect(copy.heading('en', { category: 'driver', city: lucknow }, 1)).toBe('1 Driver Job in Lucknow');
    expect(copy.heading('hi', { category: 'driver', city: lucknow }, 1)).toBe('लखनऊ में 1 ड्राइवर की नौकरी');
    expect(copy.heading('en', { category: 'driver', city: lucknow }, 0)).toBe('Driver Jobs in Lucknow');
    expect(copy.heading('hi', { category: 'driver', city: lucknow }, 0)).toBe('लखनऊ में ड्राइवर की नौकरियाँ');
    expect(copy.heading('en', { category: 'factory-worker' }, 1500, true)).toBe('1,500 Factory Worker Jobs in India');
    expect(copy.heading('hi', { category: 'factory-worker' }, 1500, true)).toBe('भारत में 1,500 फैक्ट्री वर्कर की नौकरियाँ');
    // A city without a Hindi name keeps its English one.
    expect(copy.heading('hi', { city: { name: 'Mhow', name_hi: null } }, 2)).toBe('Mhow में 2 नौकरियाँ');
  });

  it('fills the title templates, falling back to a shorter title when a long city name would not fit', () => {
    expect(copy.listingTitle('en', { city: lucknow }, '12 Jobs in Lucknow')).toBe('12 Jobs in Lucknow – Latest Job Vacancies in Lucknow | LocalJobs');
    expect(copy.listingTitle('hi', { city: lucknow }, 'लखनऊ में 12 नौकरियाँ')).toBe('लखनऊ में 12 नौकरियाँ – लखनऊ में नई नौकरियाँ | LocalJobs');
    expect(copy.listingTitle('en', { category: 'driver', city: lucknow }, 'Driver Jobs in Lucknow')).toBe('Driver Jobs in Lucknow – Apply Now | LocalJobs');
    expect(copy.listingTitle('hi', { category: 'driver', city: lucknow }, 'लखनऊ में 3 ड्राइवर की नौकरियाँ')).toBe(
      'लखनऊ में 3 ड्राइवर की नौकरियाँ – अभी आवेदन करें | LocalJobs',
    );
    const far = { name: 'Thiruvananthapuram', name_hi: null };
    expect(copy.listingTitle('en', { city: far }, '1,234 Jobs in Thiruvananthapuram')).toBe('1,234 Jobs in Thiruvananthapuram | LocalJobs');
  });

  it('writes descriptions dated today in India, with or without a number', () => {
    expect(copy.listingDescription('en', { city: lucknow }, 12, at)).toBe(
      `22 Dec 2026 – 12 open jobs in Lucknow: driver, delivery, helper, cook and more. ${PERKS_EN}`,
    );
    expect(copy.listingDescription('hi', { city: lucknow }, 12, at)).toBe(
      `22 दिसंबर 2026 – लखनऊ में 12 नौकरियाँ: ड्राइवर, डिलीवरी, हेल्पर, रसोइया और भी। ${PERKS_HI}`,
    );
    expect(copy.listingDescription('en', { category: 'driver', city: lucknow }, 0, at)).toBe(`22 Dec 2026 – Open driver jobs in Lucknow. ${PERKS_EN}`);
    expect(copy.listingDescription('hi', { category: 'driver', city: lucknow }, 1, at)).toBe(`22 दिसंबर 2026 – लखनऊ में 1 ड्राइवर की नौकरी। ${PERKS_HI}`);
    expect(copy.listingDescription('en', { category: 'driver' }, 4, at)).toBe(`22 Dec 2026 – 4 open driver jobs in India. ${PERKS_EN}`);
    // 19:00 UTC on the 22nd is 00:30 on the 23rd in India.
    expect(copy.today('en', new Date('2026-12-22T19:00:00Z'))).toBe('23 Dec 2026');
    expect(copy.today('hi', new Date('2026-12-22T18:00:00Z'))).toBe('22 दिसंबर 2026');
  });

  it('writes pay with Indian digit grouping', () => {
    expect(copy.formatNumber(1234567)).toBe('12,34,567');
    expect(copy.pay({ salary_min: 12000, salary_max: 18000, salary_type: 'monthly' }, 'en')).toBe('₹12,000–18,000 a month');
    expect(copy.pay({ salary_min: 12000, salary_max: 18000, salary_type: 'monthly' }, 'hi')).toBe('₹12,000–18,000 महीना');
    expect(copy.pay({ salary_min: null, salary_max: 650, salary_type: 'daily' }, 'en')).toBe('₹650 a day');
    expect(copy.pay({ salary_min: 150000, salary_max: null, salary_type: 'negotiable' }, 'en')).toBe('₹1,50,000');
    expect(copy.pay({ salary_min: null, salary_max: null, salary_type: 'monthly' }, 'en')).toBeNull();
  });

  it('describes a job from the fields it has', () => {
    const job = { title: 'Driver', location: 'Gomti Nagar', city: 'Lucknow', employment_type: 'full-time', experience_required: 2, salary_min: 12000, salary_max: 18000, salary_type: 'monthly' };
    expect(copy.jobTitle('en', job, 'Lucknow', 'Acme Logistics')).toBe('Driver job in Gomti Nagar, Lucknow – Acme Logistics | LocalJobs');
    expect(copy.jobTitle('hi', job, 'लखनऊ', 'Acme Logistics')).toBe('लखनऊ में Driver की नौकरी – Acme Logistics | LocalJobs');
    expect(copy.jobDescription('en', job, 'Lucknow')).toBe('₹12,000–18,000 a month · Full-time · 2 years of experience · Gomti Nagar, Lucknow · Apply on LocalJobs');
    expect(copy.jobDescription('hi', job, 'लखनऊ')).toBe('₹12,000–18,000 महीना · फुल टाइम · 2 साल का अनुभव · Gomti Nagar, लखनऊ · LocalJobs पर आवेदन करें');
    const bare = { ...job, location: null, experience_required: null, salary_min: null, salary_max: null };
    expect(copy.jobDescription('en', bare, 'Lucknow')).toBe('Full-time · Lucknow · Apply on LocalJobs');
    expect(copy.jobTitle('en', bare, 'Lucknow', null)).toBe('Driver job in Lucknow | LocalJobs');
  });
});

describe('escaping', () => {
  it('escapes text and attribute values', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  });

  it('keeps JSON-LD inside its script: no "<", no raw line or paragraph separator, the same value back', () => {
    const LINE = String.fromCharCode(0x2028);
    const PARAGRAPH = String.fromCharCode(0x2029);
    const BACKSLASH = String.fromCharCode(92);
    const value = { name: `a${LINE}b${PARAGRAPH}c</script><!--` };
    const json = scriptJson(value);
    expect([json.includes('<'), json.includes(LINE), json.includes(PARAGRAPH)]).toEqual([false, false, false]);
    expect(json).toContain(`a${BACKSLASH}u2028b${BACKSLASH}u2029c${BACKSLASH}u003c/script>${BACKSLASH}u003c!--`);
    expect(JSON.parse(json)).toEqual(value);
  });
});

describe('SEO pages over open jobs in Lucknow and Bengaluru', () => {
  useSeededDatabase();
  beforeEach(async () => {
    clearSeoCaches();
    let minutesAgo = 0;
    for (const job of Object.values(JOBS)) await addJob(job, ++minutesAgo);
  });

  describe('GET /api/public/seo/page', () => {
    it('builds a city page: spec copy, the list filter and total, links and JSON-LD', async () => {
      const page = await seoPage('/jobs-in-lucknow');
      expect(page).toMatchObject({
        kind: 'listing',
        lang: 'en',
        status: 200,
        robots: 'index,follow',
        title: '4 Jobs in Lucknow – Latest Job Vacancies in Lucknow | LocalJobs',
        description: `${copy.today('en')} – 4 open jobs in Lucknow: driver, delivery, helper, cook and more. ${PERKS_EN}`,
        h1: '4 Jobs in Lucknow',
        canonical: `${ORIGIN}/jobs-in-lucknow`,
        alternates: { en: `${ORIGIN}/jobs-in-lucknow`, hi: `${ORIGIN}/hi/jobs-in-lucknow` },
        breadcrumbs: [
          { label: 'Home', path: '/' },
          { label: 'Jobs in Lucknow', path: '/jobs-in-lucknow' },
        ],
        filter: { city: 'Lucknow' },
        total: 4,
        city: { slug: 'lucknow', name: 'Lucknow', name_hi: 'लखनऊ', state: 'Uttar Pradesh' },
      });
      expect(page.category).toBeUndefined();
      expect(page.clusters).toEqual([
        {
          key: 'by-work',
          title: 'Jobs in Lucknow by work',
          links: [
            { label: 'Driver Jobs in Lucknow', path: '/driver-jobs-in-lucknow', count: 3 },
            { label: 'Cook Jobs in Lucknow', path: '/cook-jobs-in-lucknow', count: 1 },
          ],
        },
        {
          key: 'more',
          title: 'Part-time and fresher jobs in Lucknow',
          links: [
            { label: 'Fresher Jobs in Lucknow', path: '/fresher-jobs-in-lucknow', count: 2 },
            { label: 'Part-time Jobs in Lucknow', path: '/part-time-jobs-in-lucknow', count: 1 },
          ],
        },
        {
          key: 'cities',
          title: 'Jobs in other cities',
          links: [
            { label: 'Jobs in Bengaluru', path: '/jobs-in-bengaluru', count: 2 },
            { label: 'Jobs in Mumbai', path: '/jobs-in-mumbai', count: 2 },
            { label: 'Jobs in Pune', path: '/jobs-in-pune', count: 1 },
          ],
        },
      ]);

      const list = (await anonymous().get('/api/public/jobs').query({ ...page.filter })).body.data as TestJob[];
      expect(list.map(job => job.id)).toEqual([JOBS.fresher.id, JOBS.partTime.id, JOBS.senior.id, JOBS.cook.id]);
      const [crumbs, itemList, faqPage] = ld(page);
      expect(crumbs).toEqual({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Jobs in Lucknow', item: `${ORIGIN}/jobs-in-lucknow` },
        ],
      });
      // The list's first jobs in the list's own order.
      expect(itemList).toEqual({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        numberOfItems: 4,
        itemListElement: list.map((job, i) => ({ '@type': 'ListItem', position: i + 1, url: ORIGIN + jobPath(job, 'en'), name: job.title })),
      });
      expect(faqPage['@type']).toBe('FAQPage');
      expect(faqPage.mainEntity.map((q: Json) => [q.name, q.acceptedAnswer.text])).toEqual(page.faq.map(item => [item.q, item.a]));
    });

    it('builds a category-in-city page in Hindi', async () => {
      const page = await seoPage('/hi/driver-jobs-in-lucknow');
      expect(page).toMatchObject({
        lang: 'hi',
        status: 200,
        title: 'लखनऊ में 3 ड्राइवर की नौकरियाँ – अभी आवेदन करें | LocalJobs',
        h1: 'लखनऊ में 3 ड्राइवर की नौकरियाँ',
        description: `${copy.today('hi')} – लखनऊ में 3 ड्राइवर की नौकरियाँ। ${PERKS_HI}`,
        canonical: `${ORIGIN}/hi/driver-jobs-in-lucknow`,
        alternates: { en: `${ORIGIN}/driver-jobs-in-lucknow`, hi: `${ORIGIN}/hi/driver-jobs-in-lucknow` },
        breadcrumbs: [
          { label: 'होम', path: '/' },
          { label: 'लखनऊ में नौकरियाँ', path: '/hi/jobs-in-lucknow' },
          { label: 'लखनऊ में ड्राइवर की नौकरियाँ', path: '/hi/driver-jobs-in-lucknow' },
        ],
        filter: { city: 'Lucknow', category: 'driver' },
        total: 3,
        category: 'driver',
      });
      expect(page.clusters.map(c => [c.key, c.title])).toEqual([
        ['same-city', 'लखनऊ में दूसरी नौकरियाँ'],
        ['same-work', 'दूसरे शहरों में ड्राइवर की नौकरियाँ'],
        ['trending', 'लोकप्रिय खोजें'],
      ]);
    });

    it('links a category-in-city page to its city, its kind of work elsewhere and popular searches', async () => {
      expect((await seoPage('/driver-jobs-in-lucknow')).clusters).toEqual([
        {
          key: 'same-city',
          title: 'Other jobs in Lucknow',
          links: [
            { label: 'Fresher Jobs in Lucknow', path: '/fresher-jobs-in-lucknow', count: 2 },
            { label: 'Cook Jobs in Lucknow', path: '/cook-jobs-in-lucknow', count: 1 },
            { label: 'Part-time Jobs in Lucknow', path: '/part-time-jobs-in-lucknow', count: 1 },
          ],
        },
        { key: 'same-work', title: 'Driver jobs in other cities', links: [{ label: 'Driver Jobs in Pune', path: '/driver-jobs-in-pune', count: 1 }] },
        {
          key: 'trending',
          title: 'Popular searches',
          links: [
            { label: 'Delivery Jobs in Bengaluru', path: '/delivery-jobs-in-bengaluru', count: 2 },
            { label: 'Cook Jobs in Lucknow', path: '/cook-jobs-in-lucknow', count: 1 },
            { label: 'Cook Jobs in Mumbai', path: '/cook-jobs-in-mumbai', count: 1 },
            { label: 'Driver Jobs in Pune', path: '/driver-jobs-in-pune', count: 1 },
            { label: 'Waiter Jobs in Mumbai', path: '/waiter-jobs-in-mumbai', count: 1 },
          ],
        },
      ]);
    });

    it('builds an all-India category page, and pseudo-categories become the list filters they stand for', async () => {
      const page = await seoPage('/driver-jobs');
      expect(page).toMatchObject({
        title: '4 Driver Jobs in India – Apply Now | LocalJobs',
        h1: '4 Driver Jobs in India',
        breadcrumbs: [
          { label: 'Home', path: '/' },
          { label: 'Driver Jobs', path: '/driver-jobs' },
        ],
        filter: { category: 'driver' },
        total: 4,
        category: 'driver',
      });
      expect(page.city).toBeUndefined();
      expect(page.clusters).toEqual([
        {
          key: 'by-city',
          title: 'Driver jobs by city',
          links: [
            { label: 'Driver Jobs in Lucknow', path: '/driver-jobs-in-lucknow', count: 3 },
            { label: 'Driver Jobs in Pune', path: '/driver-jobs-in-pune', count: 1 },
          ],
        },
        {
          key: 'other-work',
          title: 'Other kinds of work',
          links: [
            { label: 'Cook Jobs', path: '/cook-jobs', count: 2 },
            { label: 'Delivery Jobs', path: '/delivery-jobs', count: 2 },
            { label: 'Fresher Jobs', path: '/fresher-jobs', count: 2 },
            { label: 'Part-time Jobs', path: '/part-time-jobs', count: 1 },
            { label: 'Waiter Jobs', path: '/waiter-jobs', count: 1 },
          ],
        },
      ]);
      expect((await seoPage('/hi/fresher-jobs')).h1).toBe('भारत में 2 फ्रेशर की नौकरियाँ');
      expect((await seoPage('/fresher-jobs')).filter).toEqual({ experience_level: 0 });
      expect((await seoPage('/part-time-jobs-in-lucknow')).filter).toEqual({ city: 'Lucknow', employment_type: 'part-time' });
    });

    it('counts exactly the jobs GET /api/public/jobs lists for the same filter, alias cities included', async () => {
      const totals: Record<string, number> = {
        '/jobs-in-lucknow': 4,
        '/driver-jobs-in-lucknow': 3,
        '/part-time-jobs-in-lucknow': 1,
        '/fresher-jobs-in-lucknow': 2,
        '/hi/cook-jobs-in-lucknow': 1,
        '/driver-jobs': 4,
        '/fresher-jobs': 2,
        '/part-time-jobs': 1,
        '/jobs-in-bangalore': 2,
        '/delivery-jobs-in-bengaluru': 2,
        '/jobs-in-mumbai': 2,
        '/driver-jobs-in-kanpur': 0,
      };
      for (const [sitePath, total] of Object.entries(totals)) {
        const page = await seoPage(sitePath);
        expect(page.total, sitePath).toBe(total);
        expect(await listTotal(page.filter), sitePath).toBe(total);
      }
    });

    it('shows on each link the total of the page it leads to', async () => {
      const links = (await seoPage('/jobs-in-lucknow')).clusters.flatMap(c => c.links);
      expect(links).toHaveLength(7);
      for (const link of links) expect((await seoPage(link.path)).total, link.path).toBe(link.count);
    });

    it('resolves an alias to the canonical city, and the list finds jobs typed under either name', async () => {
      expect(await seoPage('/jobs-in-bangalore')).toMatchObject({
        status: 200,
        robots: 'index,follow',
        canonical: `${ORIGIN}/jobs-in-bengaluru`,
        alternates: { en: `${ORIGIN}/jobs-in-bengaluru`, hi: `${ORIGIN}/hi/jobs-in-bengaluru` },
        city: { slug: 'bengaluru', name: 'Bengaluru', name_hi: 'बेंगलुरु', state: 'Karnataka' },
        filter: { city: 'Bengaluru' },
        total: 2,
        h1: '2 Jobs in Bengaluru',
      });
      for (const city of ['Bengaluru', 'Bangalore', 'bangalore']) expect(await listTotal({ city }), city).toBe(2);
      expect((await seoPage('/hi/jobs-in-bengaluru')).h1).toBe('बेंगलुरु में 2 नौकरियाँ');
      expect(await seoPage('/jobs-in-new-delhi')).toMatchObject({
        canonical: `${ORIGIN}/jobs-in-delhi`,
        city: { slug: 'delhi', name: 'Delhi', name_hi: 'दिल्ली' },
      });
    });

    it('drops the number at zero, asks not to be indexed and still offers links', async () => {
      const page = await seoPage('/driver-jobs-in-kanpur');
      expect(page).toMatchObject({
        status: 200,
        robots: 'noindex,follow',
        total: 0,
        title: 'Driver Jobs in Kanpur – Apply Now | LocalJobs',
        h1: 'Driver Jobs in Kanpur',
        description: `${copy.today('en')} – Open driver jobs in Kanpur. ${PERKS_EN}`,
      });
      expect(page.clusters.map(c => c.key)).toEqual(['same-work', 'trending']);
      expect((await seoPage('/hi/jobs-in-kanpur')).h1).toBe('कानपुर में नौकरियाँ');
    });

    it('answers a path naming an unknown city or kind of work with a 404 page of suggestions, over HTTP 200', async () => {
      for (const sitePath of ['/jobs-in-atlantis', '/astronaut-jobs-in-lucknow', '/astronaut-jobs', '/hi/driver-jobs-in-atlantis']) {
        const page = await seoPage(sitePath);
        expect(page, sitePath).toMatchObject({ kind: 'listing', status: 404, robots: 'noindex,follow', faq: [], jsonLd: [] });
        expect(page.total, sitePath).toBeUndefined();
        expect(page.clusters.length, sitePath).toBeGreaterThan(0);
      }
      expect(await seoPage('/jobs-in-atlantis')).toMatchObject({ title: 'Page not found | LocalJobs', canonical: `${ORIGIN}/jobs-in-atlantis` });
      expect((await seoPage('/hi/driver-jobs-in-atlantis')).clusters[0]).toMatchObject({ key: 'by-city', title: 'शहर के हिसाब से ड्राइवर की नौकरियाँ' });
    });

    it('validates the path and refuses one outside the grammar', async () => {
      const ask = (query: Record<string, string>) => anonymous().get('/api/public/seo/page').query(query);
      expect((await ask({})).status).toBe(400);
      expect((await ask({ path: 'jobs-in-lucknow' })).status).toBe(400);
      expect((await ask({ path: `/${'a'.repeat(300)}` })).status).toBe(400);
      const outside = await ask({ path: '/about' });
      expect(outside.status).toBe(404);
      expect(outside.body).toMatchObject({ success: false, code: 'NOT_FOUND' });
    });

    it('asks only the questions the data can answer, the same facts in both languages', async () => {
      const before = await seoPage('/driver-jobs-in-lucknow');
      expect(before.faq.map(item => item.q)).toEqual([
        'How much do driver jobs in Lucknow pay?',
        'Who is hiring for driver jobs in Lucknow?',
        'Can freshers apply for driver jobs in Lucknow?',
        'Are there part-time driver jobs in Lucknow?',
        'How do I apply?',
        'Is LocalJobs free for job seekers?',
        'Are these employers verified?',
      ]);
      const answers = before.faq.map(item => item.a);
      // Pay is over monthly salaries: P25 of the lows, P75 of the highs, and the highest.
      expect(answers[0]).toBe('Most driver jobs in Lucknow pay between ₹11,000 and ₹21,500 a month; the highest listed now is ₹25,000.');
      expect(answers.slice(1, 4)).toEqual([
        'Acme Logistics and Beta Foods are hiring now.',
        'Yes. 1 of these 3 jobs needs no experience.',
        'Yes. 1 of these 3 jobs is part-time.',
      ]);
      expect(answers[6]).toBe('3 of these jobs are from employers whose business details we checked; they show a Verified badge.');
      expect((await seoPage('/hi/driver-jobs-in-lucknow')).faq.slice(0, 2)).toEqual([
        { q: 'लखनऊ में ड्राइवर की नौकरियों में कितनी तनख्वाह मिलती है?', a: 'ज़्यादातर नौकरियों में ₹11,000 से ₹21,500 महीना मिलता है; अभी सबसे ज़्यादा ₹25,000 महीना है।' },
        { q: 'लखनऊ में ड्राइवर की नौकरियों के लिए कौन भर्ती कर रहा है?', a: 'Acme Logistics और Beta Foods अभी भर्ती कर रहे हैं।' },
      ]);
      // A page never asks about itself, and pay needs three monthly salaries.
      expect((await seoPage('/part-time-jobs-in-lucknow')).faq.map(item => item.q)).toEqual([
        'Who is hiring for part-time jobs in Lucknow?',
        'How do I apply?',
        'Is LocalJobs free for job seekers?',
        'Are these employers verified?',
      ]);
      expect((await seoPage('/fresher-jobs-in-lucknow')).faq.map(item => item.q)).toEqual([
        'Who is hiring for fresher jobs in Lucknow?',
        'How do I apply?',
        'Is LocalJobs free for job seekers?',
        'Are these employers verified?',
      ]);

      // Two monthly salaries, no fresher, no part-time job, no verified employer: those questions go.
      await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', JOBS.partTime.id).execute();
      await db.updateTable('jobs').set({ experience_required: 2 }).where('id', '=', JOBS.fresher.id).execute();
      await db.updateTable('employer_profiles').set({ verification_status: 'pending' }).execute();
      clearSeoCaches();
      expect((await seoPage('/driver-jobs-in-lucknow')).faq.map(item => item.q)).toEqual([
        'Who is hiring for driver jobs in Lucknow?',
        'How do I apply?',
        'Is LocalJobs free for job seekers?',
      ]);
      expect((await seoPage('/driver-jobs-in-lucknow')).faq[0].a).toBe('Acme Logistics is hiring now.');
    });

    it('builds a job page: the public job, similar jobs, a JobPosting and no contact details', async () => {
      const sitePath = jobPath(JOBS.fresher, 'en');
      expect(sitePath).toBe(`/job/driver-lucknow-${JOBS.fresher.id}`);
      const page = await seoPage(sitePath);
      const job = (await anonymous().get(`/api/public/jobs/${JOBS.fresher.id}`)).body.data;
      expect(page.job).toEqual(job);
      expect(page).toMatchObject({
        kind: 'job',
        lang: 'en',
        status: 200,
        robots: 'index,follow',
        title: 'Driver job in Gomti Nagar, Lucknow – Acme Logistics | LocalJobs',
        description: '₹12,000–18,000 a month · Full-time · No experience needed · Gomti Nagar, Lucknow · Apply on LocalJobs',
        h1: 'Driver',
        canonical: ORIGIN + sitePath,
        alternates: { en: ORIGIN + sitePath, hi: `${ORIGIN}/hi${sitePath}` },
        breadcrumbs: [
          { label: 'Home', path: '/' },
          { label: 'Jobs in Lucknow', path: '/jobs-in-lucknow' },
          { label: 'Driver Jobs in Lucknow', path: '/driver-jobs-in-lucknow' },
          { label: 'Driver', path: sitePath },
        ],
        faq: [],
      });
      expect(page.clusters.map(c => [c.key, c.title])).toEqual([
        ['same-city', 'More jobs in Lucknow'],
        ['same-work', 'Driver jobs in other cities'],
        ['trending', 'Popular searches'],
      ]);
      // The same kind of work, the job's own city first, as the list shows them.
      const similar = page.similar as Json[];
      expect(similar.map(item => item.id)).toEqual([JOBS.partTime.id, JOBS.senior.id, IDS.J1]);
      const listed = (await anonymous().get('/api/public/jobs').query({ city: 'Lucknow', category: 'driver' })).body.data as Json[];
      expect(similar[0]).toEqual(listed.find(item => item.id === JOBS.partTime.id));

      const [crumbs, posting] = ld(page);
      expect(crumbs.itemListElement.map((item: Json) => item.item)).toEqual([
        `${ORIGIN}/`,
        `${ORIGIN}/jobs-in-lucknow`,
        `${ORIGIN}/driver-jobs-in-lucknow`,
        ORIGIN + sitePath,
      ]);
      expect(posting).toEqual({
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        title: 'Driver',
        description: 'Driver needed in Lucknow',
        datePosted: new Date(job.created_at).toISOString(),
        validThrough: new Date(job.expiry_date).toISOString(),
        employmentType: 'FULL_TIME',
        hiringOrganization: { '@type': 'Organization', name: 'Acme Logistics', logo: 'https://res.cloudinary.com/test-cloud/image/upload/v1/acme-logo.png' },
        jobLocation: {
          '@type': 'Place',
          address: {
            '@type': 'PostalAddress',
            streetAddress: 'Gomti Nagar',
            addressLocality: 'Lucknow',
            addressRegion: 'Uttar Pradesh',
            postalCode: '226010',
            addressCountry: 'IN',
          },
        },
        baseSalary: { '@type': 'MonetaryAmount', currency: 'INR', value: { '@type': 'QuantitativeValue', minValue: 12000, maxValue: 18000, unitText: 'MONTH' } },
        identifier: { '@type': 'PropertyValue', name: 'LocalJobs', value: JOBS.fresher.id },
      });
      const text = JSON.stringify(page);
      expect(text).not.toContain(PHONE);
      expect(text).not.toContain(EMAIL);
    });

    it('maps experience, daily wages and the Hindi job copy', async () => {
      const senior = ld(await seoPage(jobPath(JOBS.senior, 'en')))[1];
      expect(senior.experienceRequirements).toEqual({ '@type': 'OccupationalExperienceRequirements', monthsOfExperience: 12 });
      const cook = await seoPage(jobPath(JOBS.cook, 'hi'));
      expect(cook).toMatchObject({
        lang: 'hi',
        title: 'लखनऊ में Cook की नौकरी – Beta Foods | LocalJobs',
        description: '₹600 प्रति दिन · दैनिक मजदूरी · अनुभव ज़रूरी नहीं · Gomti Nagar, लखनऊ · LocalJobs पर आवेदन करें',
      });
      const posting = ld(cook)[1];
      expect(posting).toMatchObject({
        employmentType: 'TEMPORARY',
        hiringOrganization: { '@type': 'Organization', name: 'Beta Foods' },
        baseSalary: { value: { minValue: 600, maxValue: 600, unitText: 'DAY' } },
      });
      expect(posting.hiringOrganization).not.toHaveProperty('logo');
      expect(posting).not.toHaveProperty('experienceRequirements');
    });

    it('answers a closed or unknown job with a 404 page that still points to open jobs', async () => {
      await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', JOBS.senior.id).execute();
      const closed = await seoPage(jobPath(JOBS.senior, 'en'));
      expect(closed).toMatchObject({
        kind: 'job',
        status: 404,
        robots: 'noindex,follow',
        title: 'Job not found | LocalJobs',
        canonical: `${ORIGIN}/job/${JOBS.senior.id}`,
        jsonLd: [],
      });
      expect(closed.job).toBeUndefined();
      expect((closed.similar as Json[]).map(item => item.id)).toEqual([JOBS.fresher.id, JOBS.partTime.id, IDS.J1]);

      const unknown = await seoPage(`/job/${uuid(999)}`);
      expect(unknown).toMatchObject({ status: 404, robots: 'noindex,follow', similar: [], jsonLd: [] });
      expect(unknown.clusters.length).toBeGreaterThan(0);
    });

    it('builds a page at most once per five minutes', async () => {
      expect((await seoPage('/jobs-in-lucknow')).total).toBe(4);
      await addJob({ ...JOBS.fresher, id: uuid(9) }, 9);
      expect((await seoPage('/jobs-in-lucknow')).total).toBe(4);
      clearSeoCaches();
      expect((await seoPage('/jobs-in-lucknow')).total).toBe(5);
    });
  });

  describe('the site: SEO pages, robots.txt and sitemaps', () => {
    /** Shaped like the web app's index.html: its own page tags, JSON-LD (one of them a FAQPage), the root and the app. */
    const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>LocalJobs - Find Jobs Near You</title>
    <meta name="title" content="LocalJobs - Find Jobs Near You" />
    <meta name="description" content="Jobs near you > anywhere in India" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <link rel="alternate" hreflang="en-IN" href="https://localjobs.example/" />
    <link rel="alternate" hreflang="hi-IN" href="https://localjobs.example/" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://localjobs.example/" />
    <meta property="og:title" content="LocalJobs - Find Jobs Near You" />
    <meta property="og:description" content="Jobs near you" />
    <meta property="og:locale" content="en_IN" />
    <meta property="og:locale:alternate" content="hi_IN" />
    <meta property="twitter:card" content="summary_large_image" />
    <meta property="twitter:url" content="https://localjobs.example/" />
    <meta property="twitter:title" content="LocalJobs - Find Jobs Near You" />
    <meta property="twitter:description" content="Jobs near you" />
    <link rel="manifest" href="/site.webmanifest" />
    <link rel="canonical" href="https://localjobs.example/" />
    <script type="application/ld+json">
    { "@context": "https://schema.org", "@type": "Organization", "name": "LocalJobs India" }
    </script>
    <script type="application/ld+json">
    { "@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [] }
    </script>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/assets/index-abc123.js"></script>
  </body>
</html>
`;
    const original = { ...config };
    let dir: string;
    let site: Express;

    beforeAll(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-site-'));
      fs.writeFileSync(path.join(dir, 'index.html'), SHELL);
      Object.assign(config, { SITE_DIR: dir });
      site = createApp();
    });
    afterAll(() => {
      Object.assign(config, original);
      fs.rmSync(dir, { recursive: true, force: true });
    });

    // XML is buffered as text only on request.
    const get = (sitePath: string) => request(site).get(sitePath).buffer(true);

    it('fills a city page into the shell: each page tag once, hreflang, JSON-LD and a readable pre-render', async () => {
      const res = await get('/jobs-in-lucknow');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.headers['content-security-policy']).toBe(SITE_CSP);
      const html = res.text;
      const canonical = `${ORIGIN}/jobs-in-lucknow`;

      expect(html).toContain('<html lang="en">');
      expect(count(html, '<title>')).toBe(1);
      expect(html).toContain('<title>4 Jobs in Lucknow – Latest Job Vacancies in Lucknow | LocalJobs</title>');
      expect(count(html, 'name="description"')).toBe(1);
      expect(html).not.toContain('anywhere in India');
      expect(html).not.toContain('name="title"');
      expect(count(html, 'name="robots"')).toBe(1);
      expect(html).toContain('<meta name="robots" content="index,follow" />');
      expect(count(html, 'rel="canonical"')).toBe(1);
      expect(html).toContain(`<link rel="canonical" href="${canonical}" />`);
      expect(hreflangs(html)).toEqual([
        ['en', canonical],
        ['hi', `${ORIGIN}/hi/jobs-in-lucknow`],
        ['x-default', canonical],
      ]);
      for (const key of ['og:title', 'og:description', 'og:url', 'og:locale', 'og:locale:alternate', 'twitter:title', 'twitter:description', 'twitter:url']) {
        expect(count(html, `"${key}"`), key).toBe(1);
      }
      expect(html).toContain(`<meta property="og:url" content="${canonical}" />`);
      expect(html).toContain('<meta property="og:locale" content="en_IN" />');
      // The shell's tags that are not about one page stay as they were.
      expect(html).toContain('<meta property="og:type" content="website" />');
      expect(html).toContain('<meta property="twitter:card" content="summary_large_image" />');
      expect(html).toContain('<link rel="manifest" href="/site.webmanifest" />');
      expect(html).toContain('<script type="module" src="/assets/index-abc123.js"></script>');
      // The shell's Organization stays; its generic FAQPage gives way to the page's own.
      expect(ldTypes(html)).toEqual(['Organization', 'BreadcrumbList', 'ItemList', 'FAQPage']);

      const root = prerenderOf(html);
      expect(root).toMatch(/^<div id="root"><div id="seo-prerender"><nav aria-label="Breadcrumb"><ol><li><a href="\/">Home<\/a><\/li><li>Jobs in Lucknow<\/li><\/ol><\/nav><h1>4 Jobs in Lucknow<\/h1>/);
      expect(count(root, '<article>')).toBe(4);
      expect(root).toContain(`<article><h2><a href="${jobPath(JOBS.fresher, 'en')}">Driver</a></h2><p>Acme Logistics · Gomti Nagar, Lucknow · ₹12,000–18,000 a month</p></article>`);
      expect(root).toContain(`<article><h2><a href="${jobPath(JOBS.cook, 'en')}">Cook</a></h2><p>Beta Foods · Gomti Nagar, Lucknow · ₹600 a day</p></article>`);
      expect(root).toContain(
        '<nav><h2>Jobs in Lucknow by work</h2><ul><li><a href="/driver-jobs-in-lucknow">Driver Jobs in Lucknow (3)</a></li><li><a href="/cook-jobs-in-lucknow">Cook Jobs in Lucknow (1)</a></li></ul></nav>',
      );
      expect(root).toContain('<h2>How do I apply?</h2><p>Open a job and tap Apply.');
      expect(html).toContain('<style>#seo-prerender{');
    });

    it('sends a Hindi page in Hindi', async () => {
      const html = (await get('/hi/jobs-in-lucknow')).text;
      expect(html).toContain('<html lang="hi">');
      expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/hi/jobs-in-lucknow" />`);
      expect(html).toContain('<meta property="og:locale" content="hi_IN" />');
      expect(html).toContain('<meta property="og:locale:alternate" content="en_IN" />');
      expect(prerenderOf(html)).toContain('<h1>लखनऊ में 4 नौकरियाँ</h1>');
    });

    it('fills a job page: JobPosting, the summary, similar jobs and no contact details', async () => {
      const sitePath = jobPath(JOBS.fresher, 'en');
      const res = await get(sitePath);
      expect(res.status).toBe(200);
      const html = res.text;
      expect(count(html, '<title>')).toBe(1);
      expect(html).toContain('<title>Driver job in Gomti Nagar, Lucknow – Acme Logistics | LocalJobs</title>');
      expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${sitePath}" />`);
      expect(hreflangs(html)).toEqual([
        ['en', ORIGIN + sitePath],
        ['hi', `${ORIGIN}/hi${sitePath}`],
        ['x-default', ORIGIN + sitePath],
      ]);
      expect(ldTypes(html)).toEqual(['Organization', 'BreadcrumbList', 'JobPosting']);
      const root = prerenderOf(html);
      expect(root).toContain('<h1>Driver</h1><p>Acme Logistics · Gomti Nagar, Lucknow · ₹12,000–18,000 a month</p><p>Driver needed in Lucknow</p>');
      expect(root).toContain(`<article><h2><a href="${jobPath(JOBS.partTime, 'en')}">Driver</a></h2>`);
      expect(html).not.toContain(PHONE);
      expect(html).not.toContain(EMAIL);
    });

    it('sends an unknown city, kind of work or job with status 404, noindex and suggestions', async () => {
      for (const sitePath of ['/jobs-in-atlantis', '/astronaut-jobs-in-lucknow', '/hi/astronaut-jobs', `/job/old-job-${uuid(999)}`]) {
        const res = await get(sitePath);
        expect(res.status, sitePath).toBe(404);
        expect(res.headers['content-type'], sitePath).toBe('text/html; charset=utf-8');
        expect(res.text, sitePath).toContain('<meta name="robots" content="noindex,follow" />');
        expect(ldTypes(res.text), sitePath).toEqual(['Organization']);
        expect(prerenderOf(res.text), sitePath).toContain('<nav><h2>');
      }
      expect((await get('/jobs-in-atlantis')).text).toContain('<title>Page not found | LocalJobs</title>');
      const head = await request(site).head('/jobs-in-atlantis');
      expect(head.status).toBe(404);
      expect(head.headers['content-type']).toBe('text/html; charset=utf-8');
    });

    it('leaves every other path exactly as before: the plain shell', async () => {
      for (const sitePath of ['/', '/jobs/123', '/jobs-in-Lucknow', '/jobs-in-lucknow/', '/worker/saved-jobs', '/job/not-a-uuid']) {
        const res = await get(sitePath);
        expect(res.status, sitePath).toBe(200);
        expect(res.text, sitePath).toBe(SHELL);
      }
    });

    it('escapes hostile job and business text: nothing runs, and JSON-LD still parses to the same text', async () => {
      const scriptJob = { ...JOBS.fresher, id: uuid(7), title: XSS_SCRIPT, location: XSS_IMG };
      const imgJob = { ...JOBS.partTime, id: uuid(8), title: XSS_IMG };
      await addJob(scriptJob, 7);
      await addJob({ ...imgJob, description: XSS_SCRIPT }, 8);
      await db.updateTable('employer_profiles').set({ business_name: XSS_IMG }).where('user_id', '=', IDS.E2).execute();

      for (const sitePath of ['/jobs-in-lucknow', '/hi/driver-jobs-in-lucknow', jobPath(scriptJob, 'en'), jobPath(imgJob, 'hi')]) {
        const res = await get(sitePath);
        expect(res.status, sitePath).toBe(200);
        const html = res.text;
        expect(html, sitePath).not.toContain('<script>alert(1)');
        expect(html, sitePath).not.toContain('<img');
        // The only scripts are the JSON-LD blocks and the app's own module, each closed where it should be.
        const blocks = ldBlocks(html);
        expect(count(html, '<script'), sitePath).toBe(blocks.length + 1);
        expect(count(html, '</script>'), sitePath).toBe(blocks.length + 1);
        for (const block of blocks) expect(block, sitePath).not.toContain('<');
        const values = JSON.stringify(blocks.map(block => JSON.parse(block)));
        expect(values, sitePath).toContain(JSON.stringify(XSS_SCRIPT).slice(1, -1));
        expect(values, sitePath).toContain(JSON.stringify(XSS_IMG).slice(1, -1));
      }
      const scriptPage = (await get(jobPath(scriptJob, 'en'))).text;
      expect(scriptPage).toContain('<title>&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt; job in');
      const imgPage = (await get(jobPath(imgJob, 'hi'))).text;
      expect(imgPage).toContain('<h1>&quot;&gt;&lt;img src=x onerror=alert(1)&gt;</h1>');
      expect(imgPage).toContain('<meta property="og:title" content="लखनऊ में &quot;&gt;&lt;img src=x onerror=alert(1)&gt; की नौकरी');
    });

    it('serves robots.txt: everything but the private areas, and the sitemap', async () => {
      const res = await get('/robots.txt');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
      expect(res.text).toBe(
        [
          'User-agent: *',
          'Allow: /',
          'Disallow: /api/',
          'Disallow: /admin',
          'Disallow: /worker/',
          'Disallow: /employer/',
          'Disallow: /auth/',
          'Disallow: /account',
          '',
          `Sitemap: ${ORIGIN}/sitemap.xml`,
          '',
        ].join('\n'),
      );
    });

    it('indexes the pages file and one jobs file per 5,000 open jobs', async () => {
      const res = await get('/sitemap.xml');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/xml; charset=utf-8');
      expect(res.headers['cache-control']).toBe('public, max-age=900');
      expect(res.text).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      expect(locs(res.text)).toEqual(['/sitemaps/pages.xml', '/sitemaps/jobs-1.xml']);
      const past = await get('/sitemaps/jobs-2.xml');
      expect(past.status).toBe(404);
      expect(past.text).toBe('');
    });

    it('lists in pages.xml the static pages and every page with open jobs, in both languages, and none without', async () => {
      const res = await get('/sitemaps/pages.xml');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/xml; charset=utf-8');
      const listings = [
        '/cook-jobs',
        '/cook-jobs-in-lucknow',
        '/cook-jobs-in-mumbai',
        '/delivery-jobs',
        '/delivery-jobs-in-bengaluru',
        '/driver-jobs',
        '/driver-jobs-in-lucknow',
        '/driver-jobs-in-pune',
        '/fresher-jobs',
        '/fresher-jobs-in-lucknow',
        '/jobs-in-bengaluru',
        '/jobs-in-lucknow',
        '/jobs-in-mumbai',
        '/jobs-in-pune',
        '/part-time-jobs',
        '/part-time-jobs-in-lucknow',
        '/waiter-jobs',
        '/waiter-jobs-in-mumbai',
      ];
      const STATIC = ['/', '/jobs', '/pricing', '/terms', '/privacy', '/refund-policy', '/grievance', '/contact'];
      const paths = locs(res.text);
      expect(paths.filter(p => STATIC.includes(p))).toEqual(STATIC);
      expect(paths.filter(p => !STATIC.includes(p) && !p.startsWith('/hi/')).sort()).toEqual(listings);
      expect(paths.filter(p => p.startsWith('/hi/')).sort()).toEqual(listings.map(p => `/hi${p}`).sort());
      expect(res.text).toContain(
        [
          `    <loc>${ORIGIN}/hi/jobs-in-lucknow</loc>`,
          `    <xhtml:link rel="alternate" hreflang="en" href="${ORIGIN}/jobs-in-lucknow"/>`,
          `    <xhtml:link rel="alternate" hreflang="hi" href="${ORIGIN}/hi/jobs-in-lucknow"/>`,
          `    <xhtml:link rel="alternate" hreflang="x-default" href="${ORIGIN}/jobs-in-lucknow"/>`,
        ].join('\n'),
      );
      for (const listing of listings) {
        const page = await seoPage(listing);
        expect([page.status, (page.total ?? 0) > 0], listing).toEqual([200, true]);
      }
    });

    it('lists open job pages with lastmod and both languages', async () => {
      await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', JOBS.senior.id).execute();
      const res = await get('/sitemaps/jobs-1.xml');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/xml; charset=utf-8');
      const paths = locs(res.text);
      // Oldest first; the seeded jobs' hand-made ids are not UUIDs, so they have no page to list.
      const ids = [JOBS.bengaluru, JOBS.bangalore, JOBS.cook, JOBS.partTime, JOBS.fresher].map(job => job.id);
      expect(paths.map(p => (parseSeoPath(p) as { jobId: string }).jobId)).toEqual(ids.flatMap(id => [id, id]));
      expect(paths.filter(p => p.startsWith('/hi/'))).toHaveLength(ids.length);
      expect(count(res.text, '<lastmod>')).toBe(paths.length);
      expect(res.text).not.toContain(JOBS.senior.id);
    });
  });
});
