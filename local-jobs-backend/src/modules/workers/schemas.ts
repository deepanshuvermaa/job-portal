import { z } from 'zod';
import { EXPERIENCE_BANDS, GENDERS, JOINING_OPTIONS, SHIFTS, WORKER_DOCUMENT_TYPES, WORKER_LANGUAGES } from '../../domain/constants';
import { paginationQuery, searchTerm } from '../../platform/http/pagination';
import {
  blankToNull,
  optionalDate,
  optionalInt,
  optionalMobile,
  optionalPincode,
  optionalText,
  requiredText,
  textList,
} from '../../platform/http/validate';

/**
 * Fields a worker may set on their own profile. Verification, ratings, counters, OCR results
 * and document references are deliberately absent: they are set only by dedicated flows.
 */
export const workerProfileShape = {
  full_name: requiredText(100).optional(),
  city: optionalText(100),
  state: optionalText(100),
  pincode: optionalPincode,
  address: optionalText(300),
  skills: textList(30, 50).optional(),
  experience_years: optionalInt(0, 60),
  minimum_salary: optionalInt(0, 10_000_000),
  joining_days: blankToNull(
    z.union([z.string().trim().max(20), z.number().int().min(0).max(365).transform(String)]).nullable(),
  ).optional(),
  preferred_job_types: textList(20, 50).optional(),
  preferred_locations: textList(20, 100).optional(),
  bio: optionalText(1000),
  contact_phone: optionalMobile,
  date_of_birth: optionalDate,
  gender: blankToNull(z.enum(GENDERS).nullable()).optional(),
};

/**
 * The profile-completion fields, chosen from chips. They are set only through the profile screen:
 * sign-up keeps the looser `workerProfileShape`, and `experience_years` here follows `experience_band`.
 */
const completionFields = {
  experience_band: blankToNull(z.enum(EXPERIENCE_BANDS).nullable()).optional(),
  joining_days: blankToNull(
    z.preprocess(value => (typeof value === 'number' ? String(value) : value), z.enum(JOINING_OPTIONS).nullable()),
  ).optional(),
  shift: blankToNull(z.enum(SHIFTS).nullable()).optional(),
  languages: z.array(z.enum(WORKER_LANGUAGES)).max(WORKER_LANGUAGES.length).transform(list => [...new Set(list)]).optional(),
  locality: optionalText(100),
};

export const updateWorkerProfileBody = z.object({ ...workerProfileShape, ...completionFields }).omit({ experience_years: true });
export type WorkerProfileInput = z.infer<typeof updateWorkerProfileBody>;

export const workerDocumentBody = z.object({ documentType: z.enum(WORKER_DOCUMENT_TYPES) });
export type WorkerDocumentType = z.infer<typeof workerDocumentBody>['documentType'];

export const browseWorkersQuery = paginationQuery.extend({
  search: searchTerm,
  city: searchTerm,
  skill: z.string().trim().min(1).max(50).optional(),
  experience: z.coerce.number().int().min(0).max(60).optional().catch(undefined),
});
export type BrowseWorkersQuery = z.infer<typeof browseWorkersQuery>;
