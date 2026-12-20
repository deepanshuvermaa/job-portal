import { istMonth } from '../../domain/ist';

/** Ledger ref of the free grant for one employer and IST month (CONTRACTS §6 A5). */
export const freeMonthlyRef = (employerId: string, at: Date): string => `${employerId}:${istMonth(at)}`;
