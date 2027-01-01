/** A copy of each account from before the first change of the day, kept for a week, so a mistake can be undone. */
import type { Express } from 'express';
import { restoreCopy } from '../shared/copies.js';
import type { AccountData } from '../shared/merge.js';
import { zonedNow } from '../shared/scheduling.js';
import { currentEmail, type AuthDeps } from './auth.js';
import type { Account } from './db.js';
import { HttpError, route } from './http.js';

const KEEP_MS = 7 * 86_400_000;
const PER_HOUR = 30;
const isId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

async function keep(deps: AuthDeps, { email, revision: _revision, ...data }: Account, reason = ''): Promise<void> {
  if (!data.businessProfile) return; // Nothing has been set up yet
  const { client } = deps.db();
  const holds = [count(data.clients.length, 'client'), count(data.appointments.length, 'appointment'), count(data.timeEntries.length, 'task')].join(', ');
  const { error } = await client.from('savepoints').insert({ user_email: email, label: reason + holds, snapshot_json: data, created_at: deps.now().toISOString() });
  if (error) throw error;
  const { error: old } = await client.from('savepoints').delete().eq('user_email', email).lte('created_at', new Date(deps.now().getTime() - KEEP_MS).toISOString());
  if (old) throw old;
}

/** Call before saving. A problem here is logged and never stops the save. */
export async function keepDailyCopy(deps: AuthDeps, email: string, timeZone = 'UTC'): Promise<void> {
  try {
    const { data, error } = await deps.db().client.from('savepoints').select('created_at').eq('user_email', email).order('created_at', { ascending: false }).limit(1);
    if (error) throw error;
    const day = (date: Date) => zonedNow(date, timeZone).date;
    if (data[0] && day(new Date(data[0].created_at)) === day(deps.now())) return;
    const account = await deps.db().account({ email });
    if (account) await keep(deps, account);
  } catch (e) { console.error('The daily copy could not be made:', e); }
}

export function copyRoutes(app: Express, deps: AuthDeps): void {
  const current = async (email: string) => {
    const account = await deps.db().account({ email });
    if (!account) throw new HttpError(404, 'Account not found');
    return account;
  };

  app.get('/api/copies', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const since = new Date(deps.now().getTime() - KEEP_MS).toISOString();
    const { data, error } = await deps.db().client.from('savepoints').select('id,label,created_at').eq('user_email', email).gt('created_at', since).order('created_at', { ascending: false });
    if (error) throw error;
    res.json(data.map((c) => ({ id: c.id, label: c.label, createdAt: new Date(c.created_at).toISOString() })));
  }));

  app.post('/api/copies', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    await deps.db().limit('copy', email, PER_HOUR, 60 * 60);
    await keep(deps, await current(email), 'Before an earnings reset: ');
    res.status(201).json({ success: true });
  }));

  app.post('/api/copies/:id/restore', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const copy = isId(req.params.id) ? await deps.db().one<{ snapshot_json: Partial<AccountData> }>('savepoints', 'snapshot_json', { id: req.params.id, user_email: email }) : null;
    if (!copy) throw new HttpError(404, 'That copy is no longer there.');
    await deps.db().limit('copy', email, PER_HOUR, 60 * 60);
    await keep(deps, await current(email), 'Before a restore: ');
    await deps.db().updateAccount(() => current(email), (now) => restoreCopy(now, copy.snapshot_json));
    res.json({ success: true });
  }));
}
