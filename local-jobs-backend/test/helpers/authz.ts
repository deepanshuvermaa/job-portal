/**
 * The authorization-matrix runner: every route × {anonymous, worker, other worker, employer,
 * other employer, admin}, plus a suspended account, a deleted account and a forged token.
 * "worker"/"employer" own the seeded resources used in the paths; "other*" do not.
 * Each module area keeps its own route table (test/authz-matrix.test.ts, test/authz/*.test.ts)
 * and calls `runAuthzMatrix`, so a new route is one table row, not a new runner.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { IDS, PERSONAS, type Persona, seedAll, authHeader, signAccess } from './fixtures';
import { PNG_1PX } from './mocks';
import { resetTestState } from './state';

export type Exp = 'ok' | number | number[];
export type Matrix = Record<Persona, Exp>;
export type Method = 'get' | 'post' | 'put' | 'delete';

export interface RouteCase {
  method: Method;
  path: string;
  body?: Record<string, any>;
  upload?: { field: string; documentType: string };
  expect: Matrix;
}

export const OK: Exp = 'ok';
export const DENY: Exp = [403, 404];
export const GONE: Exp = [401, 403, 404];

export const all = (e: Exp): Matrix => ({ anon: e, worker: e, otherWorker: e, employer: e, otherEmployer: e, admin: e });
export const PUBLIC = all(OK);
export const AUTHED: Matrix = { anon: 401, worker: OK, otherWorker: OK, employer: OK, otherEmployer: OK, admin: OK };
export const WORKER_ONLY: Matrix = { anon: 401, worker: OK, otherWorker: OK, employer: 403, otherEmployer: 403, admin: 403 };
export const WORKER_OWNER: Matrix = { ...WORKER_ONLY, otherWorker: DENY };
export const EMPLOYER_ONLY: Matrix = { anon: 401, worker: 403, otherWorker: 403, employer: OK, otherEmployer: OK, admin: 403 };
export const EMPLOYER_OWNER: Matrix = { ...EMPLOYER_ONLY, otherEmployer: DENY };
export const ADMIN_ONLY: Matrix = { anon: 401, worker: 403, otherWorker: 403, employer: 403, otherEmployer: 403, admin: OK };
export const REMOVED: Matrix = { ...all(GONE), admin: 404 };

export const future = () => new Date(Date.now() + 86400000).toISOString();

function send(rc: RouteCase, headers: Record<string, string>) {
  let req = request(app)[rc.method](rc.path).set(headers);
  if (rc.upload) {
    req = req.field('documentType', rc.upload.documentType).attach(rc.upload.field, PNG_1PX, 'file.png');
  } else if (rc.body) {
    req = req.send(rc.body);
  }
  return req;
}

function assertStatus(status: number, exp: Exp, body: unknown, label: string) {
  const detail = `${label} → ${status} ${JSON.stringify(body)?.slice(0, 300)}`;
  if (exp === 'ok') {
    expect(status >= 200 && status < 300, `expected 2xx: ${detail}`).toBe(true);
  } else if (Array.isArray(exp)) {
    expect(exp, `expected one of ${exp.join('/')}: ${detail}`).toContain(status);
  } else {
    expect(status, `expected ${exp}: ${detail}`).toBe(exp);
  }
}

/** Registers the matrix, identity and role-claim suites for `routes`. */
export function runAuthzMatrix(routes: RouteCase[]): void {
  beforeEach(async () => {
    await resetTestState();
    await seedAll();
  });

  describe('authorization matrix', () => {
    describe.each(routes.map(r => ({ ...r, name: `${r.method.toUpperCase()} ${r.path}` })))('$name', rc => {
      it.each([...PERSONAS])('%s', async persona => {
        const res = await send(rc, authHeader(persona) as Record<string, string>);
        assertStatus(res.status, rc.expect[persona], res.body, `${persona} ${rc.method.toUpperCase()} ${rc.path}`);
        if (res.status >= 400 && res.headers['content-type']?.includes('json')) {
          expect(res.body.success, 'error responses keep { success: false }').toBe(false);
          expect(typeof res.body.code, `error responses carry a code: ${JSON.stringify(res.body)}`).toBe('string');
        }
      });
    });
  });

  const PROTECTED = routes.filter(r => r.expect.anon === 401);

  describe('suspended, deleted and forged identities on every protected route', () => {
    it.each(PROTECTED.map(r => [`${r.method.toUpperCase()} ${r.path}`, r] as const))(
      'suspended account → 403 ACCOUNT_SUSPENDED: %s',
      async (_name, rc) => {
        const res = await send(rc, { Authorization: `Bearer ${signAccess(IDS.BANNED, 'worker')}` });
        expect(res.status, JSON.stringify(res.body)).toBe(403);
        expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
      },
    );

    it.each(PROTECTED.map(r => [`${r.method.toUpperCase()} ${r.path}`, r] as const))(
      'deleted or unknown account → 401: %s',
      async (_name, rc) => {
        const deleted = await send(rc, { Authorization: `Bearer ${signAccess(IDS.DELETED, 'worker')}` });
        expect(deleted.status, JSON.stringify(deleted.body)).toBe(401);
        const legacyAdmin = await send(rc, { Authorization: `Bearer ${signAccess('admin-user-id', 'admin')}` });
        expect(legacyAdmin.status, JSON.stringify(legacyAdmin.body)).toBe(401);
      },
    );

    it.each(PROTECTED.map(r => [`${r.method.toUpperCase()} ${r.path}`, r] as const))(
      'token signed with another secret → 401: %s',
      async (_name, rc) => {
        const jwt = await import('jsonwebtoken');
        const forged = jwt.sign({ userId: IDS.A1, role: 'admin' }, 'not-the-server-secret', { expiresIn: '15m' });
        const res = await send(rc, { Authorization: `Bearer ${forged}` });
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      },
    );
  });

  const adminOnly = routes.filter(r => r.expect === ADMIN_ONLY);
  // A table with no admin-only routes (most lanes) must not register an empty suite, which vitest rejects.
  describe.skipIf(adminOnly.length === 0)('role comes from the database, not the token claim', () => {
    it.each(adminOnly.map(r => [`${r.method.toUpperCase()} ${r.path}`, r] as const))(
      'worker holding a token that claims admin is still refused: %s',
      async (_name, rc) => {
        const res = await send(rc, { Authorization: `Bearer ${signAccess(IDS.W1, 'admin')}` });
        expect(res.status).toBe(403);
      },
    );
  });
}
