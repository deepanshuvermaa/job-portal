import type { RequestHandler } from 'express';
import { z, type ZodTypeAny } from 'zod';

interface RequestSchemas {
  params?: ZodTypeAny;
  query?: ZodTypeAny;
  body?: ZodTypeAny;
}

/**
 * Replaces params, query and body with their parsed form, so unknown fields are dropped
 * before any handler sees them. A ZodError reaches the central handler as VALIDATION_ERROR.
 */
export function validate(schemas: RequestSchemas): RequestHandler {
  return (req, _res, next) => {
    if (schemas.params) req.params = schemas.params.parse(req.params);
    if (schemas.query) req.query = schemas.query.parse(req.query);
    if (schemas.body) req.body = schemas.body.parse(req.body ?? {});
    next();
  };
}

// ---- shared field rules (one definition per kind of input) ----

/** Treats '' (what HTML forms send for an empty field) as null. */
export const blankToNull = <T extends ZodTypeAny>(schema: T) =>
  z.preprocess(value => (typeof value === 'string' && value.trim() === '' ? null : value), schema);

export const requiredText = (max: number) => z.string().trim().min(1, 'This field is required').max(max);
export const optionalText = (max: number) => blankToNull(z.string().trim().max(max).nullable()).optional();
export const optionalInt = (min: number, max: number) =>
  blankToNull(z.coerce.number().int().min(min).max(max).nullable()).optional();
export const textList = (maxItems: number, maxLength: number) =>
  z.array(z.string().trim().min(1).max(maxLength)).max(maxItems);

export const mobileNumber = z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number');
export const optionalMobile = blankToNull(mobileNumber.nullable()).optional();
export const optionalPincode = blankToNull(
  z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode').nullable(),
).optional();
export const optionalDate = blankToNull(
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD format').nullable(),
).optional();

export const idParam = z.string().trim().min(1).max(100);
