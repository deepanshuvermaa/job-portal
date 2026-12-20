/**
 * #19: interviews are booked through POST /api/interviews/schedule into scheduled_interviews. The old path that wrote a time and place straight onto
 * the application through the status update is gone; the fields are ignored like any unknown field.
 */
import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

describe('#19 no interview time or place on the application', () => {
  it('a status update ignores interview_scheduled_at and interview_location', async () => {
    const res = await as('employer')
      .put(`/api/employers/applications/${IDS.APP1}`)
      .send({ status: 'shortlisted', interview_scheduled_at: '2026-12-30T10:00:00Z', interview_location: 'Shop 4, MG Road' });
    expect(res.status).toBe(200);
    const row = await db.selectFrom('applications').select(['interview_scheduled_at', 'interview_location']).where('id', '=', IDS.APP1).executeTakeFirstOrThrow();
    expect(row).toEqual({ interview_scheduled_at: null, interview_location: null });
  });
});
