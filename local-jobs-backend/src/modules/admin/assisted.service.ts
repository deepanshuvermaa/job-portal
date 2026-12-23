/**
 * Assisted posting: an admin posts a job for an employer who will not fill the form themselves (on a call, at their
 * shop). The employer is found by phone, or an account is opened for them with the basics, so when they sign in with
 * that number (OTP, or the temporary password the admin gave them) the job is already theirs. An existing account's
 * details and password are never changed here; User 360 has its own actions for that.
 */
import { firebaseUidForPhone } from '../../platform/auth/firebase';
import { hashPassword } from '../../platform/auth/password';
import { db, inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import * as authRepo from '../auth/repository';
import { assertUsablePassword } from '../auth/service';
import * as employersRepo from '../employers/repository';
import { createJob } from '../jobs/service';
import { audit } from './repository';
import type { AssistedJobInput } from './schemas';
import type { AdminContext } from './service';

type EmployerDetails = AssistedJobInput['employer'];

function profileOf(userId: string, employer: EmployerDetails) {
  return {
    user_id: userId,
    business_name: employer.business_name,
    contact_person: employer.contact_person,
    business_type: employer.business_type ?? null,
    city: employer.city,
    state: employer.state ?? null,
    locality: employer.locality ?? null,
    address: employer.address ?? null,
    contact_phone: employer.phone,
    verification_status: 'pending',
  };
}

/** The employer account for this number: the existing one, or a new one opened with these details. */
async function employerAccountFor(ctx: AdminContext, employer: EmployerDetails): Promise<{ employerId: string; created: boolean }> {
  const existing = await authRepo.findByPhone(employer.phone);
  if (existing) {
    if (existing.deleted_at) throw AppError.conflict('This number belongs to a removed account. Restore it first, or use another number.');
    if (existing.role !== 'employer') throw AppError.conflict('This number is registered as a worker or an admin, not as an employer');
    if (existing.is_active === false) throw AppError.conflict('This employer is suspended. Lift the suspension before posting for them.');
    // Signed in once with an OTP but never finished the business profile: the admin's details complete it.
    if (!(await employersRepo.hasProfile(existing.id))) {
      await inTransaction(async trx => {
        await employersRepo.insertProfile(profileOf(existing.id, employer), trx);
        await audit({ ...ctx, action: 'complete_employer_profile', targetType: 'user', targetId: existing.id, details: { for: 'assisted_posting' } }, trx);
      });
    }
    return { employerId: existing.id, created: false };
  }

  if (employer.email && (await db.selectFrom('users').select('id').where('email', '=', employer.email).executeTakeFirst())) {
    throw AppError.conflict('This email is already used by another account');
  }
  if (employer.password) assertUsablePassword(employer.password, employer.phone);
  const hash = employer.password ? await hashPassword(employer.password) : null;
  const id = await firebaseUidForPhone(employer.phone);
  await inTransaction(async trx => {
    await authRepo.insert({ id, phone: employer.phone, role: 'employer', email: employer.email ?? null }, trx);
    await employersRepo.insertProfile(profileOf(id, employer), trx);
    if (hash) await authRepo.savePassword(id, { hash, temporary: true, setBy: ctx.adminId }, trx);
    await audit(
      { ...ctx, action: 'create_employer_account', targetType: 'user', targetId: id, details: { for: 'assisted_posting', password_set: Boolean(hash), email_set: Boolean(employer.email) } },
      trx,
    );
  });
  return { employerId: id, created: true };
}

/**
 * Opening the account and posting the job are two steps: if the job is refused (a plan limit, a suspended employer),
 * the account stays, audited, and posting again finds it.
 */
export async function postJobForEmployer(ctx: AdminContext, input: AssistedJobInput) {
  const { employer, job } = input;
  const { employerId, created } = await employerAccountFor(ctx, employer);
  const posted = await createJob(employerId, { ...job, contact_phone: job.contact_phone ?? employer.phone }, (trx, saved) =>
    audit({ ...ctx, action: 'post_job_for_employer', targetType: 'job', targetId: saved.id, details: { employer_id: employerId, consent: true } }, trx),
  );
  return { job: posted, employer: { id: employerId, created, password_set: created && Boolean(employer.password) } };
}
