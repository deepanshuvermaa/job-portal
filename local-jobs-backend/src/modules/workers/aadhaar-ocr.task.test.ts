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
