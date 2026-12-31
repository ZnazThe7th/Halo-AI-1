import { BookingError } from '../shared/booking.js';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** An expected problem whose message is safe to show to the person using Halo. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: object = {}) { super(message); }
}

export const route = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res).catch(next); };

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) { res.status(err.status).json({ error: err.message, ...err.extra }); return; }
  if (err instanceof BookingError) { res.status(err.status).json({ error: err.message }); return; }
  const status = (err as { status?: number }).status;
  if (status === 400 || status === 413) { res.status(status).json({ error: status === 413 ? 'Too much data' : 'Invalid request' }); return; }
  console.error('Unexpected error:', err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
