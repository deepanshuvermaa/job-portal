import type { Insertable, Updateable } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import type { Testimonials } from '../../platform/db/database.types';

const COLUMNS = ['id', 'quote', 'quote_hindi', 'author_name', 'author_role', 'author_company', 'photo_url', 'is_active', 'display_order', 'created_at', 'updated_at'] as const;

/** Hidden ones too, in the order the landing page uses. */
export function listAll() {
  return db.selectFrom('testimonials').select(COLUMNS).orderBy('display_order', 'asc').orderBy('created_at', 'asc').execute();
}

export function exists(id: string) {
  return db.selectFrom('testimonials').select('id').where('id', '=', id).executeTakeFirst();
}

export function insert(values: Insertable<Testimonials>, conn: Executor) {
  return conn.insertInto('testimonials').values(values).returning(COLUMNS).executeTakeFirstOrThrow();
}

/** Undefined when there is no such testimonial. */
export function update(id: string, values: Updateable<Testimonials>, conn: Executor) {
  return conn.updateTable('testimonials').set(values).where('id', '=', id).returning(COLUMNS).executeTakeFirst();
}

export function remove(id: string, conn: Executor) {
  return conn.deleteFrom('testimonials').where('id', '=', id).returning(['id', 'author_name', 'photo_url']).executeTakeFirst();
}
