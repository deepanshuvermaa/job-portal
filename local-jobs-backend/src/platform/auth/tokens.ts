/**
 * App tokens: a 15-minute access token and a 30-day refresh token, signed with separate secrets.
 */
import type { Request } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { ROLES, type Role } from '../../domain/constants';
import { config } from '../config';
import { AppError } from '../http/app-error';

export interface TokenClaims {
  userId: string;
  role: Role;
  /** `users.token_version` when issued (#15). Refresh refuses a token behind it. Tokens from before it count as 0. */
  tv: number;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

const claimsSchema = z.object({ userId: z.string().min(1), role: z.enum(ROLES), tv: z.number().int().nonnegative().default(0) });

function sign(claims: TokenClaims, secret: string, expiresIn: string): string {
  return jwt.sign({ userId: claims.userId, role: claims.role, tv: claims.tv }, secret, { expiresIn } as SignOptions);
}

function verify(token: string, secret: string): TokenClaims {
  try {
    return claimsSchema.parse(jwt.verify(token, secret));
  } catch {
    throw AppError.unauthorized('Your session has expired. Please log in again.');
  }
}

export function issueTokens(userId: string, role: Role, tokenVersion: number): TokenPair {
  const claims = { userId, role, tv: tokenVersion };
  return {
    accessToken: sign(claims, config.JWT_SECRET, config.JWT_EXPIRES_IN),
    refreshToken: sign(claims, config.JWT_REFRESH_SECRET, config.JWT_REFRESH_EXPIRES_IN),
  };
}

export const verifyAccessToken = (token: string) => verify(token, config.JWT_SECRET);
export const verifyRefreshToken = (token: string) => verify(token, config.JWT_REFRESH_SECRET);

export function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7).trim() || undefined : undefined;
}
