import type { ErrorRequestHandler, RequestHandler } from 'express';
import { MulterError } from 'multer';
import { ZodError } from 'zod';
import { mapDbError } from '../db/db';
import { reportError } from '../sentry';
import { AppError } from './app-error';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(AppError.notFound('Route not found'));
};

function isBodyParserError(err: unknown): err is { type: string; status: number } {
  return typeof err === 'object' && err !== null && 'type' in err && 'status' in err;
}

function toAppError(err: unknown): AppError | null {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    const fields = err.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message }));
    return AppError.validation('Please check the highlighted fields', fields);
  }
  if (err instanceof MulterError) {
    return AppError.validation(err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 5 MB)' : 'Upload failed');
  }
  if (isBodyParserError(err) && err.status < 500) return AppError.validation('The request body is not valid');
  return mapDbError(err);
}

/** The single place that turns errors into `{ success: false, error, code, errors? }`. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const known = toAppError(err);
  const error = known ?? new AppError('INTERNAL', 500, 'Something went wrong. Please try again.');
  if (!known || error.status >= 500) {
    req.log?.error({ err }, 'request failed');
    reportError(err, String(req.id ?? ''));
  }
  res.status(error.status).json({
    success: false,
    error: error.message,
    code: error.code,
    ...(error.errors ? { errors: error.errors } : {}),
    ...(error.details ? { details: error.details } : {}),
  });
};
