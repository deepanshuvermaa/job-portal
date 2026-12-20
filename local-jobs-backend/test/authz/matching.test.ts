/**
 * Authorization for two-sided matching: suggested workers and invites belong to the job's employer, invites to the worker.
 */
import { IDS } from '../helpers/fixtures';
import { runAuthzMatrix, EMPLOYER_OWNER, WORKER_ONLY, type RouteCase } from '../helpers/authz';

const ROUTES: RouteCase[] = [
  { method: 'get', path: `/api/employers/jobs/${IDS.J1}/suggested-workers`, expect: EMPLOYER_OWNER },
  { method: 'post', path: `/api/employers/jobs/${IDS.J1}/invites`, body: { worker_id: IDS.W2 }, expect: EMPLOYER_OWNER },
  { method: 'get', path: '/api/workers/invites', expect: WORKER_ONLY },
];

runAuthzMatrix(ROUTES);
