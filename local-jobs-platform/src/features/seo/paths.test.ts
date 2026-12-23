import { describe, expect, it } from 'vitest';
import { applyPath } from './applyPath';
import { jobPath, listingPath, seoRoute, sitePath } from './paths';

const ID = 'd0000000-0000-4000-8000-000000000011';

describe('jobPath', () => {
  // Expected values come from the server's jobPath (local-jobs-backend/src/modules/seo/paths.ts), so links match its canonical URLs.
  it.each([
    [{ title: 'Delivery Boy', city: 'Lucknow', job_type: 'delivery' }, 'delivery-boy-lucknow'],
    [{ title: 'ड्राइवर चाहिए', city: 'Lucknow', job_type: 'driver' }, 'driver-lucknow'],
    [{ title: 'Café Waiter (Night)', city: 'Navi Mumbai', job_type: 'waiter' }, 'cafe-waiter-night-navi-mumbai'],
    [{ title: "Owner's Driver", city: 'Bengaluru', job_type: 'driver' }, 'owners-driver-bengaluru'],
    [
      { title: 'Senior Security Supervisor for a very large housing society campus', city: 'Thiruvananthapuram', job_type: 'security' },
      'senior-security-supervisor-for-a-very-large-housing-society',
    ],
  ])('builds the same slug as the server for %j', (job, slug) => {
    expect(jobPath({ id: ID, ...job }, 'en')).toBe(`/job/${slug}-${ID}`);
    expect(jobPath({ id: ID, ...job }, 'hi')).toBe(`/hi/job/${slug}-${ID}`);
  });

  it('is a page the app routes to', () => {
    expect(seoRoute(jobPath({ id: ID, title: '!!!', city: null, job_type: null }, 'en'))).toEqual({ kind: 'job', lang: 'en' });
  });
});

describe('listingPath', () => {
  it('names the city and the kind of work in the URL', () => {
    expect(listingPath('en', { city: 'Lucknow' })).toBe('/jobs-in-lucknow');
    expect(listingPath('hi', { city: 'Navi Mumbai', kind: 'driver' })).toBe('/hi/driver-jobs-in-navi-mumbai');
    expect(listingPath('en', { kind: 'part-time' })).toBe('/part-time-jobs');
    expect(listingPath('hi')).toBe('/jobs');
  });
});

describe('seoRoute', () => {
  it.each([
    ['/jobs-in-lucknow', { kind: 'listing', lang: 'en' }],
    ['/hi/factory-worker-jobs-in-navi-mumbai', { kind: 'listing', lang: 'hi' }],
    ['/fresher-jobs', { kind: 'listing', lang: 'en' }],
    [`/hi/job/${ID}`, { kind: 'job', lang: 'hi' }],
  ])('recognises %s', (path, route) => {
    expect(seoRoute(path)).toEqual(route);
  });

  it.each(['/jobs', '/hi', '/hi/', '/pricing', '/job/driver-lucknow-demo-job-1', '/jobs-in-', '/Jobs-in-Lucknow', `/jobs-in-${'a'.repeat(200)}`])(
    'leaves %s to the rest of the app',
    (path) => {
      expect(seoRoute(path)).toBeNull();
    },
  );
});

describe('sitePath', () => {
  it("keeps the path of the server's absolute URLs", () => {
    expect(sitePath('https://example.com/hi/jobs-in-pune?x=1')).toBe('/hi/jobs-in-pune?x=1');
    expect(sitePath('/jobs-in-pune')).toBe('/jobs-in-pune');
  });
});

describe('applyPath', () => {
  it('sends visitors to sign in first, workers straight to the job, and employers nowhere', () => {
    expect(applyPath(undefined, ID)).toBe(`/auth/phone?intent=worker&next=${encodeURIComponent(`/worker/jobs/${ID}`)}`);
    expect(applyPath('worker', ID)).toBe(`/worker/jobs/${ID}`);
    expect(applyPath('employer', ID)).toBeNull();
    expect(applyPath('admin', ID)).toBeNull();
  });
});
