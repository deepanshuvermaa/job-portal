/**
 * Testimonials (owner only): real users' words on the landing page, entered by the team once the person has agreed.
 * Every write is audited in the same transaction; the agreement itself lives only in the audit entry of the create.
 */
import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { detectKind } from '../../platform/http/upload';
import { uploadPublicImage } from '../../platform/storage/cloudinary';
import { audit } from './repository';
import type { CreateTestimonialInput, EditTestimonialInput } from './schemas';
import type { AdminContext } from './service';
import * as repo from './testimonials.repository';

const notFound = () => AppError.notFound('Testimonial not found');

export const listTestimonials = () => repo.listAll();

export async function createTestimonial(ctx: AdminContext, input: CreateTestimonialInput) {
  const { consent, ...values } = input;
  return inTransaction(async trx => {
    const row = await repo.insert(values, trx);
    await audit({ ...ctx, action: 'create_testimonial', targetType: 'testimonial', targetId: row.id, details: { author_name: row.author_name, is_active: row.is_active, consent } }, trx);
    return row;
  });
}

export async function editTestimonial(ctx: AdminContext, id: string, input: EditTestimonialInput) {
  return inTransaction(async trx => {
    const row = await repo.update(id, input, trx);
    if (!row) throw notFound();
    await audit({ ...ctx, action: 'edit_testimonial', targetType: 'testimonial', targetId: id, details: { changed: Object.keys(input), is_active: row.is_active } }, trx);
    return row;
  });
}

/** The photo, if any, stays in storage; only the reference goes with the row. */
export async function deleteTestimonial(ctx: AdminContext, id: string) {
  await inTransaction(async trx => {
    const row = await repo.remove(id, trx);
    if (!row) throw notFound();
    await audit({ ...ctx, action: 'delete_testimonial', targetType: 'testimonial', targetId: id, details: { author_name: row.author_name, had_photo: Boolean(row.photo_url) } }, trx);
  });
  return { message: 'Testimonial deleted' };
}

/** The upload middleware also lets PDFs through (for documents); a face on the website must be a photo. */
export async function setTestimonialPhoto(ctx: AdminContext, id: string, file: Buffer) {
  const kind = detectKind(file);
  if (kind !== 'jpeg' && kind !== 'png') throw AppError.validation('Please upload a photo (JPG or PNG), not a PDF');
  if (!(await repo.exists(id))) throw notFound();
  const url = await uploadPublicImage(file, `testimonials/${id}`, `photo-${Date.now()}`);
  return inTransaction(async trx => {
    const row = await repo.update(id, { photo_url: url }, trx);
    if (!row) throw notFound();
    await audit({ ...ctx, action: 'set_testimonial_photo', targetType: 'testimonial', targetId: id, details: { photo_url: url } }, trx);
    return row;
  });
}
