import type { Insertable } from 'kysely';
import { db } from '../../platform/db/db';
import type { JobTemplates } from '../../platform/db/database.types';

const TEMPLATE_COLUMNS = [
  'id',
  'employer_id',
  'template_name',
  'title',
  'description',
  'job_type',
  'employment_type',
  'location',
  'city',
  'state',
  'pincode',
  'salary_min',
  'salary_max',
  'salary_type',
  'required_skills',
  'experience_required',
  'education_required',
  'vacancies',
  'benefits',
  'working_hours',
  'contact_phone',
  'contact_email',
  'created_at',
  'updated_at',
] as const;

export function insert(values: Insertable<JobTemplates>) {
  return db.insertInto('job_templates').values(values).returning(TEMPLATE_COLUMNS).executeTakeFirstOrThrow();
}

export function listByEmployer(employerId: string) {
  return db
    .selectFrom('job_templates')
    .select(TEMPLATE_COLUMNS)
    .where('employer_id', '=', employerId)
    .orderBy('created_at', 'desc')
    .execute();
}

export function findOwned(templateId: string, employerId: string) {
  return db
    .selectFrom('job_templates')
    .select(TEMPLATE_COLUMNS)
    .where('id', '=', templateId)
    .where('employer_id', '=', employerId)
    .executeTakeFirst();
}

export async function deleteOwned(templateId: string, employerId: string): Promise<boolean> {
  const result = await db
    .deleteFrom('job_templates')
    .where('id', '=', templateId)
    .where('employer_id', '=', employerId)
    .executeTakeFirst();
  return result.numDeletedRows > 0n;
}
