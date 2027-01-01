import type { Request } from 'express';

/** Halo's own address, for links in emails. */
export function appUrl(req: Request): string {
  const fixed = process.env.PUBLIC_APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  return (fixed || `http://${req.headers.host}`).replace(/\/$/, '');
}
