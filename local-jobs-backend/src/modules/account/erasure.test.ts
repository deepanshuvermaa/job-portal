import { describe, expect, it, vi } from 'vitest';
import { initFirebase } from '../../platform/auth/firebase';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { cloudinaryMock, deleteFirebaseAuthUser } from '../../../test/helpers/mocks';
import { cloudProviders, type ErasureProviders } from './erasure';
import { anonymiseDueAccounts } from './service';

useSeededDatabase();

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const userRow = (id: string) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

async function dueWorker(id: string = IDS.W1): Promise<void> {
  await db.updateTable('users').set({ deletion_requested_at: daysAgo(31), deleted_at: daysAgo(31), is_active: false }).where('id', '=', id).execute();
}

function fakeProviders(): ErasureProviders & { deleteAssets: ReturnType<typeof vi.fn>; deleteAuthUser: ReturnType<typeof vi.fn> } {
  return { deleteAssets: vi.fn(async () => 'deleted' as const), deleteAuthUser: vi.fn(async () => 'deleted' as const) };
}

describe('erasure at the providers', () => {
  it('deletes the person’s files and login once, and records both steps', async () => {
    const providers = fakeProviders();
    await dueWorker();

    expect(await anonymiseDueAccounts(db, new Date(), providers)).toBe(1);

    expect(providers.deleteAssets.mock.calls).toEqual([[IDS.W1]]);
    expect(providers.deleteAuthUser.mock.calls).toEqual([[IDS.W1]]);
    expect(await userRow(IDS.W1)).toMatchObject({
      anonymised_at: expect.any(Date),
      erasure_assets_deleted_at: expect.any(Date),
      erasure_auth_deleted_at: expect.any(Date),
      erasure_failures: 0,
      erasure_error: null,
    });
  });

  it('does nothing on the next run: no second anonymise, no second provider call', async () => {
    const providers = fakeProviders();
    await dueWorker();
    await anonymiseDueAccounts(db, new Date(), providers);
    const anonymisedAt = (await userRow(IDS.W1)).anonymised_at;

    expect(await anonymiseDueAccounts(db, new Date(), providers)).toBe(0);

    expect(providers.deleteAssets).toHaveBeenCalledTimes(1);
    expect(providers.deleteAuthUser).toHaveBeenCalledTimes(1);
    expect((await userRow(IDS.W1)).anonymised_at).toEqual(anonymisedAt);
  });

  it('retries only the failed step on the next run, without anonymising again', async () => {
    const providers = fakeProviders();
    providers.deleteAuthUser.mockRejectedValueOnce(new Error('firebase is down'));
    await dueWorker();

    await expect(anonymiseDueAccounts(db, new Date(), providers)).rejects.toThrow(/1 account erasure steps failed/);
    const afterFailure = await userRow(IDS.W1);
    expect(afterFailure).toMatchObject({ anonymised_at: expect.any(Date), erasure_assets_deleted_at: expect.any(Date), erasure_auth_deleted_at: null, erasure_failures: 1, erasure_error: 'firebase is down' });

    expect(await anonymiseDueAccounts(db, new Date(), providers)).toBe(0);

    expect(providers.deleteAssets).toHaveBeenCalledTimes(1);
    expect(providers.deleteAuthUser).toHaveBeenCalledTimes(2);
    const done = await userRow(IDS.W1);
    expect(done.anonymised_at).toEqual(afterFailure.anonymised_at);
    expect(done).toMatchObject({ erasure_auth_deleted_at: expect.any(Date), erasure_error: null, erasure_failures: 1 });
  });

  it('lets one account’s provider failure leave the others finished', async () => {
    const providers = fakeProviders();
    providers.deleteAssets.mockImplementation(async (id: string) => {
      if (id === IDS.W1) throw new Error('cloudinary is down');
      return 'deleted';
    });
    await dueWorker(IDS.W1);
    await dueWorker(IDS.W2);

    await expect(anonymiseDueAccounts(db, new Date(), providers)).rejects.toThrow();

    expect(await userRow(IDS.W1)).toMatchObject({ erasure_assets_deleted_at: null, erasure_auth_deleted_at: expect.any(Date) });
    expect(await userRow(IDS.W2)).toMatchObject({ erasure_assets_deleted_at: expect.any(Date), erasure_auth_deleted_at: expect.any(Date) });
  });

  it('skips a provider that is not configured, leaving the step open for when it is', async () => {
    const providers = fakeProviders();
    providers.deleteAssets.mockResolvedValue('unconfigured');
    await dueWorker();

    expect(await anonymiseDueAccounts(db, new Date(), providers)).toBe(1);

    expect(await userRow(IDS.W1)).toMatchObject({ erasure_assets_deleted_at: null, erasure_auth_deleted_at: expect.any(Date), erasure_failures: 0 });
    providers.deleteAssets.mockResolvedValue('deleted');
    await anonymiseDueAccounts(db, new Date(), providers);
    expect((await userRow(IDS.W1)).erasure_assets_deleted_at).not.toBeNull();
  });

  it('also finishes accounts that were anonymised before provider steps existed', async () => {
    const providers = fakeProviders();
    await db.updateTable('users').set({ anonymised_at: daysAgo(10), deletion_requested_at: daysAgo(40) }).where('id', '=', IDS.W2).execute();

    expect(await anonymiseDueAccounts(db, new Date(), providers)).toBe(0);

    expect(providers.deleteAuthUser.mock.calls).toEqual([[IDS.W2]]);
    expect((await userRow(IDS.W2)).erasure_auth_deleted_at).not.toBeNull();
  });
});

describe('the Cloudinary and Firebase adapters', () => {
  it('removes every kind of asset under the user’s own folders only, page by page', async () => {
    cloudinaryMock.api.delete_resources_by_prefix.mockResolvedValueOnce({ deleted: {}, partial: true });

    expect(await cloudProviders.deleteAssets(IDS.W1)).toBe('deleted');

    const calls = cloudinaryMock.api.delete_resources_by_prefix.mock.calls;
    expect(calls.map(([prefix]) => prefix)).toEqual(
      expect.arrayContaining(['job-platform/workers/user-worker-1/', 'job-platform/employers/user-worker-1/']),
    );
    expect(calls.every(([prefix]) => prefix.endsWith(`/${IDS.W1}/`))).toBe(true);
    const kinds = calls.filter(([prefix]) => prefix.includes('/workers/')).map(([, options]) => `${options.resource_type}:${options.type}`);
    expect(new Set(kinds)).toEqual(new Set(['image:upload', 'image:authenticated', 'video:upload', 'raw:upload']));
    // The first call reported more to delete, so that kind is asked again.
    expect(calls).toHaveLength(9);
  });

  it('deletes the Firebase Auth user, and treats one that is already gone as done', async () => {
    initFirebase();
    expect(await cloudProviders.deleteAuthUser(IDS.W1)).toBe('deleted');
    expect(deleteFirebaseAuthUser).toHaveBeenCalledWith(IDS.W1);

    deleteFirebaseAuthUser.mockRejectedValueOnce(Object.assign(new Error('no such user'), { code: 'auth/user-not-found' }));
    expect(await cloudProviders.deleteAuthUser(IDS.W2)).toBe('deleted');

    deleteFirebaseAuthUser.mockRejectedValueOnce(Object.assign(new Error('quota'), { code: 'auth/quota-exceeded' }));
    await expect(cloudProviders.deleteAuthUser(IDS.W2)).rejects.toThrow('quota');
  });
});
