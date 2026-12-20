import { vi } from 'vitest';
import { api } from '../../../services/api';

export const recentJob = {
  id: 'job-1',
  title: 'Delivery rider',
  city: 'Indore',
  salary_min: 12000,
  salary_max: 15000,
  salary_type: 'monthly',
  employment_type: 'full_time',
  status: 'open',
  created_at: new Date().toISOString(),
  employer: { business_name: 'Quick Mart', is_verified: true },
};

interface MockData {
  jobs?: unknown[];
  saved?: unknown[];
  applications?: unknown[];
  profile?: Record<string, unknown>;
}

/** Answers api.get by URL, like the backend's { success, data } envelope. */
export function mockWorkerApi({ jobs = [], saved = [], applications = [], profile = { city: 'Indore' } }: MockData) {
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/api/public/jobs') return { data: { success: true, data: jobs, pagination: { page: 1, totalPages: 1 } } };
    if (url === '/api/workers/saved-jobs') return { data: { success: true, data: saved } };
    if (url === '/api/workers/applications') return { data: { success: true, data: applications } };
    if (url === '/api/workers/profile') return { data: { success: true, data: profile } };
    return { data: { success: true, data: [] } };
  });
}
