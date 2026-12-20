import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import { offsetOf, withTotal, type Pagination } from '../../platform/http/pagination';

const REVIEW_COLUMNS = ['r.id', 'r.reviewer_id', 'r.reviewee_id', 'r.job_id', 'r.rating', 'r.comment', 'r.review_type', 'r.created_at'] as const;

export function insert(review: {
  reviewerId: string;
  revieweeId: string;
  jobId: string;
  applicationId: string;
  rating: number;
  comment: string | null;
  type: 'worker_to_employer' | 'employer_to_worker';
}) {
  return db
    .insertInto('reviews')
    .values({
      reviewer_id: review.reviewerId,
      reviewee_id: review.revieweeId,
      job_id: review.jobId,
      application_id: review.applicationId,
      rating: review.rating,
      comment: review.comment,
      review_type: review.type,
      is_verified: true,
    })
    .returning(['id', 'reviewer_id', 'reviewee_id', 'job_id', 'rating', 'comment', 'review_type', 'created_at'])
    .executeTakeFirstOrThrow();
}

const visibleTo = (revieweeId: string, type: 'employer_to_worker' | 'worker_to_employer') =>
  db.selectFrom('reviews as r').where('r.reviewee_id', '=', revieweeId).where('r.review_type', '=', type).where('r.is_visible', '=', true);

/** Visible reviews of a worker, a page at a time, with the reviewing business name (never a phone number). */
export function listForWorker(workerId: string, page: Pagination) {
  const base = visibleTo(workerId, 'employer_to_worker');
  return withTotal(
    base
      .leftJoin('employer_profiles as ep', 'ep.user_id', 'r.reviewer_id')
      .select([...REVIEW_COLUMNS, 'ep.business_name as reviewer_name'])
      .orderBy('r.created_at', 'desc')
      .orderBy('r.id', 'desc')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    base.select(eb => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
  );
}

/** Visible reviews of an employer, a page at a time, with the reviewing worker's name (never a phone number). */
export function listForEmployer(employerId: string, page: Pagination) {
  const base = visibleTo(employerId, 'worker_to_employer');
  return withTotal(
    base
      .leftJoin('worker_profiles as wp', 'wp.user_id', 'r.reviewer_id')
      .select([...REVIEW_COLUMNS, 'wp.full_name as reviewer_name'])
      .orderBy('r.created_at', 'desc')
      .orderBy('r.id', 'desc')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    base.select(eb => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
  );
}

export type VisibilityChange = 'changed' | 'unchanged' | 'missing';

/** Reports whether anything changed, so a repeated hide leaves no audit row. The rating follows through a trigger. */
export async function setVisible(reviewId: string, visible: boolean, conn: Executor = db): Promise<VisibilityChange> {
  const updated = await conn
    .updateTable('reviews')
    .set({ is_visible: visible })
    .where('id', '=', reviewId)
    .where(eb => eb.or([eb('is_visible', 'is', null), eb('is_visible', '!=', visible)]))
    .returning('id')
    .executeTakeFirst();
  if (updated) return 'changed';
  const exists = await conn.selectFrom('reviews').select('id').where('id', '=', reviewId).executeTakeFirst();
  return exists ? 'unchanged' : 'missing';
}

/** Every review for the console, newest first, with both people's names (never a phone number). */
export async function listForAdmin(filters: { hidden?: boolean }, page: Pagination) {
  let base = db
    .selectFrom('reviews as r')
    .leftJoin('worker_profiles as rwp', 'rwp.user_id', 'r.reviewer_id')
    .leftJoin('employer_profiles as rep', 'rep.user_id', 'r.reviewer_id')
    .leftJoin('worker_profiles as twp', 'twp.user_id', 'r.reviewee_id')
    .leftJoin('employer_profiles as tep', 'tep.user_id', 'r.reviewee_id')
    .leftJoin('jobs as j', 'j.id', 'r.job_id');
  if (filters.hidden !== undefined) base = base.where('r.is_visible', filters.hidden ? '=' : 'is not', false);
  const [rows, count] = await Promise.all([
    base
      .select([
        ...REVIEW_COLUMNS,
        'r.is_visible',
        'j.title as job_title',
        sql<string | null>`coalesce(rwp.full_name, rep.business_name)`.as('reviewer_name'),
        sql<string | null>`coalesce(twp.full_name, tep.business_name)`.as('reviewee_name'),
      ])
      .orderBy('r.created_at', 'desc')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    base.select(eb => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
  ]);
  return { rows: rows.map(({ is_visible, ...row }) => ({ ...row, hidden: is_visible === false })), total: count.total };
}

export interface PendingReview {
  application_id: string;
  job_id: string;
  job_title: string;
  reviewee_id: string;
  reviewee_name: string | null;
  hired_at: Date | null;
}

/** Hires from at least a week ago that the user has not reviewed, newest first: what the review prompt sheet offers. */
export async function listPending(userId: string, side: 'worker' | 'employer', limit: number): Promise<PendingReview[]> {
  const mine = side === 'worker' ? sql`a.worker_id` : sql`j.employer_id`;
  const other = side === 'worker' ? sql`j.employer_id` : sql`a.worker_id`;
  const name = side === 'worker' ? sql`ep.business_name` : sql`wp.full_name`;
  const { rows } = await sql<PendingReview>`
    select a.id as application_id, j.id as job_id, j.title as job_title, ${other} as reviewee_id, ${name} as reviewee_name, a.hired_at
      from applications a
      join jobs j on j.id = a.job_id
      left join employer_profiles ep on ep.user_id = j.employer_id
      left join worker_profiles wp on wp.user_id = a.worker_id
     where a.status = 'hired' and a.hired_at <= now() - interval '7 days' and ${mine} = ${userId}
       and not exists (select 1 from reviews r where r.reviewer_id = ${userId} and r.job_id = j.id and r.reviewee_id = ${other})
     order by a.hired_at desc nulls last
     limit ${limit}`.execute(db);
  return rows;
}

export interface DuePrompt {
  application_id: string;
  job_id: string;
  job_title: string;
  worker_id: string;
  employer_id: string;
  worker_reviewed: boolean;
  employer_reviewed: boolean;
}

/** Hires made between `since` and `until` where at least one side has not reviewed the other. */
export async function duePrompts(conn: Executor, since: Date, until: Date): Promise<DuePrompt[]> {
  const { rows } = await sql<DuePrompt>`
    select a.id as application_id, j.id as job_id, j.title as job_title, a.worker_id, j.employer_id,
           exists (select 1 from reviews r where r.job_id = j.id and r.reviewer_id = a.worker_id and r.reviewee_id = j.employer_id) as worker_reviewed,
           exists (select 1 from reviews r where r.job_id = j.id and r.reviewer_id = j.employer_id and r.reviewee_id = a.worker_id) as employer_reviewed
      from applications a join jobs j on j.id = a.job_id
     where a.status = 'hired' and a.hired_at > ${since} and a.hired_at <= ${until}`.execute(conn);
  return rows.filter(row => !row.worker_reviewed || !row.employer_reviewed);
}
