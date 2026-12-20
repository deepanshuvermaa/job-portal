import { LIMITS } from '../../domain/constants';
import { AppError } from '../../platform/http/app-error';
import * as employersRepo from '../employers/repository';
import { holdDetails, moderateJob } from '../jobs/moderation';
import { assertGoodStanding } from '../jobs/service';
import * as jobsRepo from '../jobs/repository';
import { onJobPublished } from '../job-alerts/instant';
import * as repo from './repository';
import type { CreateTemplateInput } from './schemas';

export function createTemplate(employerId: string, input: CreateTemplateInput) {
  return repo.insert({ ...input, location: input.location ?? input.city, employer_id: employerId });
}

export const listTemplates = (employerId: string) => repo.listByEmployer(employerId);

export async function deleteTemplate(employerId: string, templateId: string): Promise<void> {
  if (!(await repo.deleteOwned(templateId, employerId))) throw AppError.notFound('Template not found');
}

/** Jobs made from a template go live like a posted job and are judged the same way, so "Jobs to check" shows why one needs a look. */
export async function createJobFromTemplate(employerId: string, templateId: string) {
  await assertGoodStanding(employerId);
  const [template, employer] = await Promise.all([repo.findOwned(templateId, employerId), employersRepo.findModeration(employerId)]);
  if (!template) throw AppError.notFound('Template not found');
  const { id: _id, template_name: _name, created_at: _created, updated_at: _updated, ...content } = template;
  const judged = { userId: employerId, verification_status: employer?.verification_status ?? null, auto_approve_jobs: employer?.auto_approve_jobs ?? null };
  const hold = holdDetails(moderateJob(content, judged), judged);
  return jobsRepo.insert({
    ...content,
    employer_id: employerId,
    status: 'open',
    approved_at: new Date(),
    moderation_reasons: hold.reasons,
    moderation_phrases: hold.phrases,
    expiry_date: new Date(Date.now() + LIMITS.JOB_DEFAULT_LIFETIME_DAYS * 86_400_000),
  }, onJobPublished);
}
