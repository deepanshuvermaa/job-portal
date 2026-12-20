import { z } from 'zod';
import { paginationQuery, searchTerm } from '../../platform/http/pagination';
import { idParam } from '../../platform/http/validate';
import { feedFilterShape, optionalFilter } from '../jobs/schemas';

export const publicJobsQuery = paginationQuery.extend(feedFilterShape);
export type PublicJobsQuery = z.infer<typeof publicJobsQuery>;

export const salaryInsightsQuery = z
  .object({ job_type: optionalFilter, city: searchTerm })
  .refine(q => q.job_type || q.city, 'Provide a job type or a city');
export type SalaryInsightsQuery = z.infer<typeof salaryInsightsQuery>;

export const jobParams = z.object({ jobId: idParam });
export const employerParams = z.object({ employerId: idParam });
export const workerParams = z.object({ workerId: idParam });
