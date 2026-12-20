import type { NextFunction, Request, RequestHandler, Response } from 'express';

export interface PageInfo {
  page: number;
  limit: number;
  total: number;
}

export function ok<T>(res: Response, data: T, message?: string, status = 200): void {
  res.status(status).json({ success: true, data, ...(message ? { message } : {}) });
}

export function created<T>(res: Response, data: T, message?: string): void {
  ok(res, data, message, 201);
}

/** `extra` adds top-level fields beside `pagination`, such as totals a page needs beyond the rows it shows. */
export function paginated<T>(res: Response, data: T[], { page, limit, total }: PageInfo, extra?: Record<string, unknown>): void {
  res.json({ success: true, data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }, ...extra });
}

/** Forwards a rejected controller promise to the central error handler (Express 4 does not). */
export function wrap<P = Record<string, string>, B = unknown, Q = unknown>(
  fn: (req: Request<P, unknown, B, Q>, res: Response) => Promise<void>,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req as unknown as Request<P, unknown, B, Q>, res).catch(next);
  };
}
