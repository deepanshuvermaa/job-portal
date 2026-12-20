/**
 * Fixed ids, phones, personas and tokens shared by the test suites. Seed rows live in seed.ts.
 */
import jwt from 'jsonwebtoken';

export const IDS = {
  W1: 'user-worker-1',
  W2: 'user-worker-2',
  E1: 'user-employer-1',
  E2: 'user-employer-2',
  A1: 'user-admin-1',
  BANNED: 'user-worker-banned',
  DELETED: 'user-worker-deleted',
  J1: 'job-open-e1',
  J2: 'job-draft-e1',
  J3: 'job-open-e2',
  J4: 'job-closed-e1',
  J5: 'job-open-e2-fresh',
  APP1: 'app-w1-j1',
  APP2: 'app-w2-j3',
  APP3: 'app-w1-j4',
  T1: 'tpl-e1',
  T2: 'tpl-e2',
  N1: 'notif-w1',
  N2: 'notif-e1',
  I1: '11111111-1111-4111-8111-111111111111',
  C1: 'conn-w1-e1',
  R1: 'report-w1',
  RV1: 'review-w1-e1',
  ORDER_E1: 'order_mock_e1_pending',
} as const;

export const PHONES = {
  W1: '9000000001',
  W2: '9000000002',
  E1: '9000000011',
  E2: '9000000012',
  A1: '9000000099',
  BANNED: '9000000003',
  DELETED: '9000000004',
};

export const PERSONAS = ['anon', 'worker', 'otherWorker', 'employer', 'otherEmployer', 'admin'] as const;
export type Persona = (typeof PERSONAS)[number];

export const PERSONA_USER: Record<Exclude<Persona, 'anon'>, { id: string; role: string }> = {
  worker: { id: IDS.W1, role: 'worker' },
  otherWorker: { id: IDS.W2, role: 'worker' },
  employer: { id: IDS.E1, role: 'employer' },
  otherEmployer: { id: IDS.E2, role: 'employer' },
  admin: { id: IDS.A1, role: 'admin' },
};

export const signAccess = (userId: string, role: string, opts: jwt.SignOptions = {}) =>
  jwt.sign({ userId, role }, process.env.JWT_SECRET as string, { expiresIn: '15m', ...opts });

export const signRefresh = (userId: string, role: string, opts: jwt.SignOptions = {}) =>
  jwt.sign({ userId, role }, process.env.JWT_REFRESH_SECRET as string, { expiresIn: '30d', ...opts });

export function tokenFor(persona: Persona): string | null {
  if (persona === 'anon') return null;
  const u = PERSONA_USER[persona];
  return signAccess(u.id, u.role);
}

export const authHeader = (persona: Persona) => {
  const t = tokenFor(persona);
  return t ? { Authorization: `Bearer ${t}` } : {};
};

export { seedAll } from './seed';
