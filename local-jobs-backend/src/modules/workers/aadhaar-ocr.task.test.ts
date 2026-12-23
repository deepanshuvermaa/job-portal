/**
 * #16 (wave 4 audit): Aadhaar OCR no longer runs in the API process. The upload stores the file and
 * enqueues one `aadhaar_ocr` background task in the same transaction; the worker fetches the private
 * file through a short-lived signed URL and keeps only the last four digits.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { as, db, settled, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { PNG_1PX, tesseractMock } from '../../../test/helpers/mocks';
import { drainTasks } from '../../../test/helpers/tasks';

useSeededDatabase();

const upload = (documentType: string) =>
  as('worker').post('/api/workers/upload-document').field('documentType', documentType).attach('document', PNG_1PX, 'doc.png');
const profile = () => db.selectFrom('worker_profiles').select(['aadhaar_front_url', 'aadhaar_last4', 'aadhaar_name', 'ocr_verified']).where('user_id', '=', IDS.W1).executeTakeFirstOrThrow();
const tasks = () => db.selectFrom('background_tasks').select(['kind', 'payload', 'dedupe_key', 'processed_at', 'attempts', 'last_error']).where('kind', '=', 'aadhaar_ocr').execute();

const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(PNG_1PX, { status: 200 }));

beforeEach(async () => {
  vi.stubGlobal('fetch', fetchMock);
  await db.updateTable('worker_profiles').set({ aadhaar_last4: null, aadhaar_name: null, ocr_verified: false }).where('user_id', '=', IDS.W1).execute();
});
afterEach(() => vi.unstubAllGlobals());

describe('Aadhaar OCR runs in the worker through the outbox (#16)', () => {
  it('enqueues one task with the upload and does no OCR in the request', async () => {
    const res = await upload('aadhaar_front');
    expect(res.status).toBe(200);
    expect(res.body.data.ocr).toBe('queued');
    await settled();
    expect(tesseractMock.recognize).not.toHaveBeenCalled();
    expect(await tasks()).toEqual([
      expect.objectContaining({ payload: { userId: IDS.W1, ref: res.body.data.ref }, dedupe_key: res.body.data.ref, processed_at: null }),
    ]);
    expect((await profile()).aadhaar_last4).toBeNull();
  });

  it('fetches the private file through a signed URL in the worker and keeps only the last four digits', async () => {
    const { ref } = (await upload('aadhaar_front')).body.data;
    expect(await drainTasks()).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/^https:\/\/api\.cloudinary\.com\/.*type=authenticated.*signature=/);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(await profile()).toMatchObject({ aadhaar_front_url: ref, aadhaar_last4: '0124', ocr_verified: true });
    expect((await tasks())[0]?.processed_at).not.toBeNull();
  });

  it('skips a scan whose document was replaced, so an old image never overwrites a newer result', async () => {
    await upload('aadhaar_front');
    const newer = (await upload('aadhaar_front')).body.data.ref;
    tesseractMock.recognize.mockClear();
    await drainTasks();
    // Two tasks finish, but only the current document is fetched and read.
    expect(tesseractMock.recognize).toHaveBeenCalledTimes(1);
    expect((await profile()).aadhaar_front_url).toBe(newer);
    expect((await tasks()).every(task => task.processed_at !== null)).toBe(true);
  });

  it('leaves the task for a retry when the file cannot be fetched', async () => {
    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 503 }));
    await upload('aadhaar_front');
    await expect(drainTasks()).resolves.toBe(0);
    const [task] = await tasks();
    expect(task).toMatchObject({ processed_at: null, attempts: 1 });
    expect(task?.last_error).toContain('503');
    expect((await profile()).aadhaar_last4).toBeNull();
  });

  it('enqueues nothing for the back side or the photo', async () => {
    await upload('aadhaar_back');
    await upload('photo');
    expect(await tasks()).toEqual([]);
  });
});

describe('the automatic ID check decides, so the admin only sees exceptions', () => {
  const uploadAs = (persona: 'worker' | 'otherWorker') =>
    as(persona).post('/api/workers/upload-document').field('documentType', 'aadhaar_front').attach('document', PNG_1PX, 'doc.png');
  const state = (userId: string) =>
    db.selectFrom('worker_profiles as p').innerJoin('users as u', 'u.id', 'p.user_id')
      .select(['p.verification_status', 'p.id_check', 'p.ocr_verified', 'p.verified_by', 'p.aadhaar_sha256', 'u.is_verified'])
      .where('p.user_id', '=', userId).executeTakeFirstOrThrow();
  beforeEach(async () => {
    // Tests in a file share one database: clear what an earlier upload stored, so each check starts clean.
    await db.updateTable('worker_profiles').set({ aadhaar_sha256: null, id_check: null, aadhaar_last4: null, aadhaar_name: null }).where('user_id', 'in', [IDS.W1, IDS.W2]).execute();
  });
  const queueIds = async () => (await as('admin').get('/api/admin/queues/worker_id_check')).body.data.map((row: { user_id: string }) => row.user_id);

  it('approves a waiting worker whose name is on the ID, audits it and tells them', async () => {
    await db.updateTable('worker_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.W1).execute();
    await uploadAs('worker');
    await drainTasks();
    expect(await state(IDS.W1)).toMatchObject({ verification_status: 'approved', id_check: 'passed', ocr_verified: true, verified_by: null, is_verified: true });
    expect((await state(IDS.W1)).aadhaar_sha256).toMatch(/^[0-9a-f]{64}$/);
    const log = await db.selectFrom('admin_logs').select(['admin_id', 'action']).where('target_user_id', '=', IDS.W1).where('action', '=', 'worker_id_auto_verified').execute();
    expect(log).toEqual([{ admin_id: null, action: 'worker_id_auto_verified' }]);
    const told = await db.selectFrom('notification_outbox').select('template').where('user_id', '=', IDS.W1).where('template', '=', 'account_verified').execute();
    expect(told).toHaveLength(1);
    expect(await queueIds()).not.toContain(IDS.W1);
  });

  it('keeps a worker whose name differs in the admin queue with the reason', async () => {
    // W2 is "Sita Devi"; the mocked card says RAVI KUMAR.
    await uploadAs('otherWorker');
    await drainTasks();
    expect(await state(IDS.W2)).toMatchObject({ verification_status: 'pending', id_check: 'name_mismatch', ocr_verified: false, is_verified: false });
    const rows = (await as('admin').get('/api/admin/queues/worker_id_check')).body.data;
    expect(rows).toContainEqual(expect.objectContaining({ user_id: IDS.W2, id_check: 'name_mismatch', full_name: 'Sita Devi', aadhaar_name: 'RAVI KUMAR' }));
  });

  it('shows the worker the result on their own profile, and clears it when they send a new photo', async () => {
    const own = async () => (await as('otherWorker').get('/api/workers/profile')).body.data;
    await uploadAs('otherWorker');
    await drainTasks();
    expect(await own()).toMatchObject({ verification_status: 'pending', id_check: 'name_mismatch' });
    // The result was about the old photo; the new one has not been read yet.
    await uploadAs('otherWorker');
    expect(await own()).toMatchObject({ id_check: null, ocr_verified: false });
    await drainTasks();
  });

  it('flags an ID another account already holds, even when the name matches', async () => {
    // W1 holds last4 0124 under RAVI KUMAR from an earlier image; W2 renames to match and sends a card with the same number.
    await db.updateTable('worker_profiles').set({ aadhaar_last4: '0124', aadhaar_name: 'RAVI KUMAR', aadhaar_sha256: 'a'.repeat(64) }).where('user_id', '=', IDS.W1).execute();
    await db.updateTable('worker_profiles').set({ full_name: 'Ravi Kumar' }).where('user_id', '=', IDS.W2).execute();
    await uploadAs('otherWorker');
    await drainTasks();
    expect(await state(IDS.W2)).toMatchObject({ verification_status: 'pending', id_check: 'duplicate', is_verified: false });
  });

  it('flags the very same image sent from a second account, even when no number can be read', async () => {
    tesseractMock.recognize.mockResolvedValueOnce({ data: { text: 'blurry' } }).mockResolvedValueOnce({ data: { text: 'blurry' } });
    await uploadAs('worker');
    await uploadAs('otherWorker');
    await drainTasks();
    // Whichever check runs second finds the first one's image.
    const outcomes = [(await state(IDS.W1)).id_check, (await state(IDS.W2)).id_check].sort();
    expect(outcomes).toEqual(['duplicate', 'unreadable']);
  });

  it('never overrides a rejection: the worker must send it for review again', async () => {
    await db.updateTable('worker_profiles').set({ verification_status: 'rejected', rejection_code: 'docs_unclear' }).where('user_id', '=', IDS.W1).execute();
    await uploadAs('worker');
    await drainTasks();
    expect(await state(IDS.W1)).toMatchObject({ verification_status: 'rejected', id_check: 'passed' });
  });

  it('lists only workers who sent an ID', async () => {
    await db.updateTable('worker_profiles').set({ verification_status: 'pending', aadhaar_front_url: null }).where('user_id', '=', IDS.W2).execute();
    expect(await queueIds()).not.toContain(IDS.W2);
  });
});
