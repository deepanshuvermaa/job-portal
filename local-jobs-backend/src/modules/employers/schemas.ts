import { z } from 'zod';
import { BUSINESS_TYPES, EMPLOYER_DOCUMENT_TYPES } from '../../domain/constants';
import { blankToNull, optionalMobile, optionalPincode, optionalText, requiredText } from '../../platform/http/validate';

/** State code, PAN, entity number, the fixed Z, a check character. Mirrored by the profile forms. */
export const GSTIN_FORMAT = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * Fields an employer may set on their own profile. Verification status, auto-approval,
 * ratings and document references are set only by admins or dedicated flows.
 */
export const employerProfileShape = {
  business_name: requiredText(150).optional(),
  business_type: blankToNull(z.enum(BUSINESS_TYPES).nullable()).optional(),
  contact_person: optionalText(100),
  contact_phone: optionalMobile,
  city: optionalText(100),
  state: optionalText(100),
  pincode: optionalPincode,
  locality: optionalText(100),
  address: optionalText(300),
  description: optionalText(2000),
  industry: optionalText(100),
  employee_count: optionalText(50),
  gst_number: blankToNull(
    z.string().trim().toUpperCase().regex(GSTIN_FORMAT, 'Enter a valid 15-character GSTIN, like 22AAAAA0000A1Z5').nullable(),
  ).optional(),
  pan_number: blankToNull(
    z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid PAN').nullable(),
  ).optional(),
};

export const updateEmployerProfileBody = z.object(employerProfileShape);
export type EmployerProfileInput = z.infer<typeof updateEmployerProfileBody>;

export const employerDocumentBody = z.object({ documentType: z.enum(EMPLOYER_DOCUMENT_TYPES) });
export type EmployerDocumentType = z.infer<typeof employerDocumentBody>['documentType'];
