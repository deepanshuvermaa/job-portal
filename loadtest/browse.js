// k6 load test for the public read paths a worker hits before signing in.
// Run against STAGING only (see loadtest/README.md), never production.
import http from 'k6/http';
import { check, sleep } from 'k6';

const API = __ENV.API_URL;
if (!API) throw new Error('Set API_URL, e.g. API_URL=https://api-staging.example.com');

export const options = {
  scenarios: {
    browse: {
      executor: 'ramping-vus',
      stages: [
        { duration: '1m', target: 50 },
        { duration: '3m', target: 200 },
        { duration: '1m', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:jobs}': ['p(95)<500'],
    'http_req_duration{name:search}': ['p(95)<700'],
    'http_req_duration{name:cities}': ['p(95)<300'],
  },
};

const CITIES = ['Indore', 'Bhopal', 'Jaipur', 'Lucknow', 'Nagpur', 'Patna', 'Surat', 'Kanpur'];
const KEYWORDS = ['driver', 'delivery', 'helper', 'electrician', 'cook', 'security'];
const pick = list => list[Math.floor(Math.random() * list.length)];

export default function browse() {
  const city = pick(CITIES);
  const jobs = http.get(`${API}/api/public/jobs?city=${city}&page=1&limit=20`, { tags: { name: 'jobs' } });
  check(jobs, { 'jobs 200': r => r.status === 200 });

  const search = http.get(`${API}/api/public/jobs?keyword=${pick(KEYWORDS)}&page=1&limit=20`, { tags: { name: 'search' } });
  check(search, { 'search 200': r => r.status === 200 });

  const cities = http.get(`${API}/api/public/cities?q=${city.slice(0, 3)}`, { tags: { name: 'cities' } });
  check(cities, { 'cities 200': r => r.status === 200 });

  sleep(1 + Math.random() * 2);
}
