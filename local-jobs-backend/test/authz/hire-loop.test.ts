/**
 * Authorization matrix for the W2-C routes: hire confirmation, interview responses and no-shows,
 * review prompts, cities and geo search.
 */
import { IDS } from '../helpers/fixtures';
import { runAuthzMatrix, type RouteCase, DENY, PUBLIC, AUTHED, WORKER_ONLY, EMPLOYER_ONLY } from '../helpers/authz';

const ROUTES: RouteCase[] = [
  { method: 'get', path: '/api/public/cities?q=pun', expect: PUBLIC },
  { method: 'get', path: '/api/public/jobs?lat=18.5&lng=73.8&radius_km=20', expect: PUBLIC },
  { method: 'get', path: '/api/workers/jobs/search?city=Pune&radius_km=10', expect: PUBLIC },
  { method: 'get', path: '/api/reviews/pending', expect: AUTHED },
  {
    method: 'post',
    path: `/api/applications/${IDS.APP1}/confirm-hire`,
    expect: { anon: 401, worker: 200, otherWorker: DENY, employer: 200, otherEmployer: DENY, admin: 403 },
  },
  {
    method: 'post',
    path: `/api/interviews/${IDS.I1}/respond`,
    body: { response: 'accepted' },
    expect: { ...WORKER_ONLY, otherWorker: DENY },
  },
  {
    // The seeded interview is two days ahead, so the owner is refused for timing, not for identity.
    method: 'post',
    path: `/api/interviews/${IDS.I1}/no-show`,
    expect: { ...EMPLOYER_ONLY, employer: 409, otherEmployer: DENY },
  },
];

runAuthzMatrix(ROUTES);
