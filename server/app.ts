/** The Halo API. Runs the same way on Vercel (api/index.ts) and locally (backend/server.ts). */
import cookieParser from 'cookie-parser';
import express from 'express';
import { hasLists, type AccountData } from '../shared/merge.js';
import { aiFromEnv, aiRoutes, type Complete } from './ai.js';
import { authRoutes, currentEmail } from './auth.js';
import { calendarRoutes } from './calendar.js';
import { claudeRoutes } from './claude.js';
import { copyRoutes, keepDailyCopy } from './copies.js';
import { Db } from './db.js';
import { mailerFromEnv, type SendMail } from './email.js';
import { teamRoutes } from './team.js';
import { errorHandler, HttpError, route } from './http.js';
import { lookRoutes } from './look.js';
import { publicRoutes } from './public.js';

export interface Options { now?: () => Date; sendMail?: SendMail | null; complete?: Complete | null; fetch?: typeof fetch }

export function createApp(options: Options = {}): express.Express {
  const app = express();
  const database = Db.fromEnv();
  const deps = {
    db: (): Db => {
      if (!database) throw new HttpError(503, 'Halo is not connected to its database yet.');
      return database;
    },
    now: options.now ?? (() => new Date()),
    sendMail: options.sendMail === undefined ? mailerFromEnv() : options.sendMail,
    complete: options.complete === undefined ? aiFromEnv() : options.complete,
    fetch: options.fetch,
  };

  app.disable('x-powered-by');
  app.use('/api/public', express.json({ limit: '50kb' }));
  app.use(express.json({ limit: '10mb' })); // A save holds the whole account
  app.use(cookieParser());

  authRoutes(app, deps);
  calendarRoutes(app, deps);
  claudeRoutes(app, deps);
  publicRoutes(app, deps);
  copyRoutes(app, deps);
  teamRoutes(app, deps);
  lookRoutes(app, deps);
  aiRoutes(app, deps);

  app.get('/api/load', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    if (req.query.after) {
      const latest = await deps.db().one<{ revision: number }>('user_data', 'revision', { email });
      if (latest?.revision === Number(req.query.after)) { res.status(204).end(); return; }
    }
    const account = await deps.db().account({ email });
    if (!account) throw new HttpError(404, 'Account not found');
    res.json(account);
  }));

  app.post('/api/save', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const { revision, ...body } = req.body ?? {};
    if (!Number.isInteger(revision)) throw new HttpError(428, 'Halo has been updated. Please refresh the page.');
    const profile = body.businessProfile;
    if (!profile || typeof profile !== 'object' || Array.isArray(profile) || !hasLists(body)) throw new HttpError(400, 'Incomplete data, so nothing was saved.');
    await keepDailyCopy(deps, email, profile.timezone);
    const saved = await deps.db().saveAccount(email, revision, body as AccountData);
    if (saved === null) throw new HttpError(409, 'Your data changed somewhere else.', { current: await deps.db().account({ email }) });
    res.json({ revision: saved });
  }));

  app.get('/api/health', (_req, res) => { res.json({ status: 'ok', database: !!database, email: !!deps.sendMail, ai: !!deps.complete }); });
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });
  app.use(errorHandler);
  return app;
}
