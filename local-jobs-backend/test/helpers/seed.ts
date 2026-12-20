/**
 * Seed rows written to the real PostgreSQL test database through the app's own Kysely instance.
 */
import { sql } from 'kysely';
import { db } from '../../src/platform/db/db';
import { IDS, PHONES } from './fixtures';

const future = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
const now = () => new Date().toISOString();

let tableList: string | undefined;

/** Empties every application table (migration bookkeeping is kept). */
export async function truncateAll(): Promise<void> {
  if (!tableList) {
    const { rows } = await sql<{ name: string }>`
      select quote_ident(tablename) as name from pg_tables
      where schemaname = 'public' and tablename not in ('schema_migrations', 'cities')`.execute(db);
    tableList = rows.map(r => r.name).join(', ');
  }
  await sql.raw(`TRUNCATE ${tableList} RESTART IDENTITY CASCADE`).execute(db);
}

const user = (id: string, phone: string, role: string, extra: Partial<{ is_active: boolean; is_verified: boolean; deleted_at: string }> = {}) => ({
  id,
  phone,
  role,
  is_active: true,
  is_verified: true,
  language: 'en',
  deleted_at: null as string | null,
  ...extra,
});

const job = (id: string, employer_id: string, title: string, status: string, extra: Record<string, string> = {}) => ({
  id,
  employer_id,
  title,
  description: `${title} needed`,
  job_type: 'driver',
  employment_type: 'full-time',
  location: 'Hinjewadi',
  city: 'Pune',
  state: 'Maharashtra',
  salary_min: 15000,
  salary_max: 20000,
  salary_type: 'monthly',
  required_skills: ['driving'],
  experience_required: 1,
  status,
  contact_phone: '9876500000',
  contact_email: 'hr@example.test',
  views_count: 10,
  is_remote: false,
  approved_at: status === 'draft' ? null : now(),
  ...extra,
});

const template = (id: string, employer_id: string) => ({
  id,
  employer_id,
  template_name: 'Driver template',
  title: 'Driver',
  description: 'Driver needed',
  job_type: 'driver',
  employment_type: 'full-time',
  location: 'Pune',
  city: 'Pune',
  salary_min: 10000,
  salary_max: 12000,
  salary_type: 'monthly',
});

async function seedUsers(): Promise<void> {
  await db
    .insertInto('users')
    .values([
      user(IDS.W1, PHONES.W1, 'worker'),
      user(IDS.W2, PHONES.W2, 'worker', { is_verified: false }),
      user(IDS.E1, PHONES.E1, 'employer'),
      user(IDS.E2, PHONES.E2, 'employer'),
      user(IDS.A1, PHONES.A1, 'admin'),
      user(IDS.BANNED, PHONES.BANNED, 'worker', { is_active: false }),
      user(IDS.DELETED, PHONES.DELETED, 'worker', { is_active: false, deleted_at: now() }),
    ])
    .execute();
  await db.insertInto('admin_roles').values({ user_id: IDS.A1, role: 'super_admin' }).execute();
}

async function seedWorkerProfiles(): Promise<void> {
  await db
    .insertInto('worker_profiles')
    .values([
      {
        user_id: IDS.W1,
        full_name: 'Ravi Kumar',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
        address: '12 MG Road',
        skills: ['driving', 'cooking'],
        experience_years: 3,
        minimum_salary: 15000,
        joining_days: '7',
        bio: 'Experienced driver',
        date_of_birth: '1995-01-01',
        gender: 'male',
        photo_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/w1-photo.png',
        resume_url: 'cld:job-platform/workers/user-worker-1/resume-1',
        aadhaar_front_url: 'cld:job-platform/workers/user-worker-1/aadhaar_front-1',
        aadhaar_back_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/legacy-aadhaar-back.png',
        aadhaar_number: null,
        aadhaar_last4: '0124',
        aadhaar_name: 'RAVI KUMAR',
        contact_phone: '9000000001',
        verification_status: 'approved',
      },
      {
        user_id: IDS.W2,
        full_name: 'Sita Devi',
        city: 'Mumbai',
        state: 'Maharashtra',
        skills: ['cleaning'],
        experience_years: 1,
        minimum_salary: 12000,
        bio: 'Housekeeping',
        contact_phone: '9000000002',
        verification_status: 'pending',
      },
      { user_id: IDS.BANNED, full_name: 'Banned Worker', city: 'Pune', verification_status: 'approved', skills: [] },
      { user_id: IDS.DELETED, full_name: 'Deleted Worker', city: 'Pune', verification_status: 'approved', skills: [], deleted_at: now() },
    ])
    .execute();
}

async function seedEmployerProfiles(): Promise<void> {
  await db
    .insertInto('employer_profiles')
    .values([
      {
        user_id: IDS.E1,
        business_name: 'Acme Logistics',
        business_type: 'company',
        contact_person: 'Anil Sharma',
        contact_phone: '9000000011',
        address: 'Plot 5, MIDC',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411057',
        gst_number: '27ABCDE1234F1Z5',
        pan_number: 'ABCDE1234F',
        gst_certificate_url: 'cld:job-platform/employers/user-employer-1/gst_certificate-1',
        pan_card_url: 'cld:job-platform/employers/user-employer-1/pan_card-1',
        company_logo_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/acme-logo.png',
        description: 'Logistics company',
        industry: 'logistics',
        employee_count: '50-100',
        verification_status: 'approved',
        auto_approve_jobs: false,
      },
      {
        user_id: IDS.E2,
        business_name: 'Beta Foods',
        business_type: 'company',
        contact_phone: '9000000012',
        city: 'Mumbai',
        state: 'Maharashtra',
        gst_number: '27FGHIJ5678K1Z5',
        pan_number: 'FGHIJ5678K',
        verification_status: 'approved',
        auto_approve_jobs: false,
      },
    ])
    .execute();
}

async function seedJobsAndApplications(): Promise<void> {
  await db
    .insertInto('jobs')
    .values([
      job(IDS.J1, IDS.E1, 'Delivery Driver', 'open'),
      job(IDS.J2, IDS.E1, 'Warehouse Helper', 'draft'),
      job(IDS.J3, IDS.E2, 'Cook', 'open', { job_type: 'cook', city: 'Mumbai' }),
      job(IDS.J4, IDS.E1, 'Loader', 'closed'),
      job(IDS.J5, IDS.E2, 'Waiter', 'open', { job_type: 'waiter', city: 'Mumbai' }),
    ])
    .execute();
  await db
    .insertInto('applications')
    .values([
      { id: IDS.APP1, job_id: IDS.J1, worker_id: IDS.W1, status: 'shortlisted', cover_letter: 'Hi' },
      { id: IDS.APP2, job_id: IDS.J3, worker_id: IDS.W2, status: 'pending', cover_letter: 'Hello' },
      { id: IDS.APP3, job_id: IDS.J4, worker_id: IDS.W1, status: 'hired', cover_letter: 'Hey' },
    ])
    .execute();
  await db.insertInto('saved_jobs').values({ worker_id: IDS.W1, job_id: IDS.J1 }).execute();
  await db.insertInto('job_templates').values([template(IDS.T1, IDS.E1), template(IDS.T2, IDS.E2)]).execute();
}

async function seedMoney(): Promise<void> {
  await db
    .insertInto('credits')
    .values([
      { employer_id: IDS.E1, credits_remaining: 5, credits_used: 0 },
      { employer_id: IDS.E2, credits_remaining: 5, credits_used: 0 },
    ])
    .execute();
  await db
    .insertInto('credit_transactions')
    .values({ employer_id: IDS.E1, amount: 149, credits: 5, razorpay_order_id: IDS.ORDER_E1, status: 'pending', plan: null })
    .execute();
}

async function seedActivity(): Promise<void> {
  await db
    .insertInto('notifications')
    .values([
      { id: IDS.N1, user_id: IDS.W1, type: 'info', title: 'Hello', message: 'For worker 1' },
      { id: IDS.N2, user_id: IDS.E1, type: 'info', title: 'Hello', message: 'For employer 1' },
    ])
    .execute();
  await db
    .insertInto('scheduled_interviews')
    .values({
      id: IDS.I1,
      // No application, so tests can book APP1 next to it (one scheduled interview per application, QE-04).
      application_id: null,
      worker_id: IDS.W1,
      employer_id: IDS.E1,
      job_id: IDS.J1,
      interview_type: 'call',
      scheduled_at: future(2),
      duration_minutes: 30,
      status: 'scheduled',
    })
    .execute();
  await db
    .insertInto('connections')
    .values({ id: IDS.C1, application_id: IDS.APP1, worker_id: IDS.W1, employer_id: IDS.E1, status: 'pending' })
    .execute();
  await db
    .insertInto('reports')
    .values({ id: IDS.R1, reporter_id: IDS.W1, reported_job_id: IDS.J3, reason: 'spam', description: 'Looks fake', status: 'pending' })
    .execute();
  await db
    .insertInto('reviews')
    .values({
      id: IDS.RV1,
      reviewer_id: IDS.W1,
      reviewee_id: IDS.E1,
      job_id: IDS.J4,
      application_id: IDS.APP3,
      rating: 5,
      comment: 'Good employer',
      review_type: 'worker_to_employer',
      is_visible: true,
    })
    .execute();
  await db
    .insertInto('job_alert_preferences')
    .values([
      { worker_id: IDS.W1, categories: [], cities: ['Pune'], employment_types: [], is_active: true, frequency: 'daily' },
      { worker_id: IDS.W2, categories: [], cities: ['Mumbai'], employment_types: [], is_active: true, frequency: 'daily' },
    ])
    .execute();
  await db.insertInto('testimonials').values({ quote: 'Great', author_name: 'A', is_active: true, display_order: 1 }).execute();
}

export async function seedAll(): Promise<void> {
  await truncateAll();
  // The migration ships the launch state (free); the paid-path suites test the charging behaviour.
  await db.insertInto('billing_settings').values({ id: 1, employer_payments_enabled: true }).execute();
  await seedUsers();
  await seedWorkerProfiles();
  await seedEmployerProfiles();
  await seedJobsAndApplications();
  await seedMoney();
  await seedActivity();
}
