import { sql } from 'kysely';
import { db } from '../../platform/db/db';
import { offsetOf, type Pagination } from '../../platform/http/pagination';
import { WORKER_CARD_COLUMNS } from '../public/worker-columns';

export interface BrowseFilters {
  search?: string;
  city?: string;
  skill?: string;
  experience?: number;
}

function approvedWorkers(filters: BrowseFilters) {
  let query = db
    .selectFrom('worker_profiles as wp')
    .innerJoin('users as u', 'u.id', 'wp.user_id')
    .where('wp.verification_status', '=', 'approved')
    .where('wp.deleted_at', 'is', null)
    .where('u.deleted_at', 'is', null)
    .where('u.is_active', 'is not', false);
  // Search terms are reduced to letters, digits and spaces by the schema, so they are safe in a pattern.
  if (filters.city) query = query.where('wp.city', 'ilike', `%${filters.city}%`);
  if (filters.skill) query = query.where(sql<boolean>`wp.skills @> ARRAY[${filters.skill}]::text[]`);
  if (filters.experience !== undefined) query = query.where('wp.experience_years', '>=', filters.experience);
  if (filters.search) {
    const pattern = `%${filters.search}%`;
    query = query.where(eb =>
      eb.or([eb('wp.full_name', 'ilike', pattern), eb('wp.city', 'ilike', pattern), eb('wp.bio', 'ilike', pattern)]),
    );
  }
  return query;
}

export async function browseApproved(filters: BrowseFilters, page: Pagination) {
  const base = approvedWorkers(filters);
  const [rows, count] = await Promise.all([
    base.select(WORKER_CARD_COLUMNS).orderBy('wp.created_at', 'desc').limit(page.limit).offset(offsetOf(page)).execute(),
    base.select(eb => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
  ]);
  return { rows, total: count.total };
}
