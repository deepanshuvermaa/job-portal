import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const skillsOf = async (userId: string) =>
  (await db.selectFrom('worker_profiles').select('skills').where('user_id', '=', userId).executeTakeFirstOrThrow()).skills;
const saveSkills = (skills: string[]) => as('otherWorker').put('/api/workers/profile').send({ skills });

describe('QW-09: profile edit keeps the signup cap of 3 kinds of work', () => {
  it('saves up to 3 and refuses a 4th with a message that says what to do', async () => {
    expect((await saveSkills(['driver', 'helper', 'cook'])).status).toBe(200);
    const fourth = await saveSkills(['driver', 'helper', 'cook', 'plumber']);
    expect(fourth.status).toBe(400);
    expect(fourth.body).toMatchObject({ code: 'VALIDATION_ERROR', error: expect.stringContaining('Remove one first') });
    expect(await skillsOf(IDS.W2)).toEqual(['driver', 'helper', 'cook']);
  });

  it('lets a profile saved before the cap remove skills, but not add more', async () => {
    const legacy = ['driving', 'licence', 'driver', 'helper', 'mechanic', 'plumber'];
    await db.updateTable('worker_profiles').set({ skills: legacy }).where('user_id', '=', IDS.W2).execute();
    expect((await saveSkills([...legacy, 'cook'])).status).toBe(400);
    expect((await saveSkills(legacy.slice(0, 5))).status).toBe(200);
    expect(await skillsOf(IDS.W2)).toEqual(legacy.slice(0, 5));
  });
});
