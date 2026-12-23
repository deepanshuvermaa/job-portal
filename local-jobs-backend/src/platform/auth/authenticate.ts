import type { Request, RequestHandler } from 'express';
import type { Role } from '../../domain/constants';
import { AppError } from '../http/app-error';
import { bearerToken, verifyAccessToken, type SignInMethod } from './tokens';
import { getUserStatus } from './user-status';

export interface AuthUser {
  userId: string;
  role: Role;
  via?: SignInMethod;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** Resolves the caller from the token, then trusts only the database for role and status. */
async function resolveUser(req: Request): Promise<AuthUser> {
  const token = bearerToken(req);
  if (!token) throw AppError.unauthorized('Please log in');
  const claims = verifyAccessToken(token);
  const status = await getUserStatus(claims.userId);
  if (!status || status.isDeleted) throw AppError.unauthorized();
  if (!status.isActive) throw new AppError('ACCOUNT_SUSPENDED', 403, 'This account is suspended');
  return { userId: status.id, role: status.role, via: claims.via };
}

export const authenticate: RequestHandler = (req, _res, next) => {
  resolveUser(req)
    .then(user => {
      req.user = user;
      next();
    })
    .catch(next);
};

/** For public routes that show more to owners and admins. A bad token means anonymous. */
export const optionalAuth: RequestHandler = (req, _res, next) => {
  if (!bearerToken(req)) return next();
  resolveUser(req)
    .then(user => {
      req.user = user;
      next();
    })
    .catch(err => (err instanceof AppError ? next() : next(err)));
};

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(AppError.unauthorized());
    if (!roles.includes(req.user.role)) return next(AppError.forbidden());
    next();
  };
}

/** The authenticated user. Only call behind `authenticate`. */
export function currentUser(req: { user?: AuthUser }): AuthUser {
  if (!req.user) throw AppError.unauthorized();
  return req.user;
}
