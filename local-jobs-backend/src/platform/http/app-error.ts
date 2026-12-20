import type { ErrorCode } from '../../domain/constants';

export interface FieldError {
  path: string;
  message: string;
}

/** Facts the app needs to word a specific error, such as the plan's job limit. Never free text. */
export type ErrorDetails = Record<string, string | number | boolean | null>;

/**
 * The only error type the API throws on purpose. `message` is short and safe to show;
 * the frontend translates by `code`. `errors` names invalid fields; `details` carries values for the message.
 */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
    message: string,
    readonly errors?: FieldError[],
    readonly details?: ErrorDetails,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static validation(message = 'Please check the details and try again', errors?: FieldError[]) {
    return new AppError('VALIDATION_ERROR', 400, message, errors);
  }

  static unauthorized(message = 'Please log in again') {
    return new AppError('UNAUTHORIZED', 401, message);
  }

  static forbidden(message = 'You do not have access to this') {
    return new AppError('FORBIDDEN', 403, message);
  }

  static notFound(message = 'Not found') {
    return new AppError('NOT_FOUND', 404, message);
  }

  static conflict(message: string) {
    return new AppError('CONFLICT', 409, message);
  }

  static unavailable(message: string) {
    return new AppError('INTERNAL', 503, message);
  }
}
