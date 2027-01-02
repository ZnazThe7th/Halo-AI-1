/** Halo in a person's other calendars, and when those calendars say they are busy. */
import { randomBytes } from 'node:crypto';
import type { Express, Response } from 'express';
import { customerEvent, eventsFile, feedEvents, ownerEvent, type CalendarEvent } from '../shared/calendar.js';
import type { CalendarLinks } from '../shared/calendarLinks.js';
import { durationOf, MAX_DAYS_AHEAD, occursOn, resolvedVisits } from '../shared/scheduling.js';
import { currentEmail, type AuthDeps } from './auth.js';
import { calendarAddress, download, readBusy, type Busy } from './busy.js';
import { HttpError, route } from './http.js';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** How old the last reading may be while customers look around, and just before a booking is accepted. */
export const LOOKING_MS = 5 * MINUTE_MS;
export const BOOKING_MS = MINUTE_MS;
const MAX_SOURCES = 3;
const SUMMARY_DAYS = 14;
const SUMMARY_TIMES = 3;
const COLUMNS = 'id,slot,url,company,busy,read_at,tried_at,failing_since';

export interface CalendarDeps extends AuthDeps { fetch?: typeof fetch }
interface Source { id: string; slot: number; url: string; company: string; busy: Busy[]; read_at: string; tried_at: string; failing_since: string | null }

const isTimeZone = (tz: unknown): tz is string => {
  if (typeof tz !== 'string' || !tz) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
};

/** Appointments are stored in local time, so a link needs to know where. The first device that asks for one decides. */
export async function rememberTimezone({ db }: Pick<AuthDeps, 'db'>, email: string, timezone: unknown): Promise<string> {
  const known = (await db().account({ email }))?.businessProfile;
  if (known?.timezone) return known.timezone;
  if (!isTimeZone(timezone)) return 'UTC';
  if (known) await db().updateAccount(() => db().account({ email }), (a) => ({ ...a, businessProfile: { ...a.businessProfile!, timezone } }));
  return timezone;
}

export function sendEvents(res: Response, events: CalendarEvent[], now: Date, name?: string): void {
  res.setHeader('Content-Disposition', 'inline; filename="halo.ics"');
  res.type('text/calendar; charset=utf-8').send(eventsFile(events, now, name));
}

/** Reads a calendar now. Throws if it can't be read. */
async function read(deps: CalendarDeps, url: string, email: string, timezone: string): Promise<Busy[]> {
  const from = deps.now().getTime() - DAY_MS;
  return readBusy(await download(url, deps.fetch), { from, to: from + (MAX_DAYS_AHEAD + 3) * DAY_MS, timezone, email });
}

/** The person's calendars, each read again if the last try is older than `maxAge`. One that can't be read keeps its last times. */
async function sources(deps: CalendarDeps, email: string, timezone: string, maxAge: number): Promise<Source[]> {
  const table = () => deps.db().client.from('calendar_sources');
  const { data, error } = await table().select(COLUMNS).match({ user_email: email }).order('slot');
  if (error) throw error;
  return Promise.all((data as Source[]).map(async (source) => {
    const now = deps.now();
    const due = now.getTime() - maxAge;
    if (Date.parse(source.tried_at) > due) return source;
    if (maxAge > BOOKING_MS) {
      // Many customers may look at once. Only the first one sends Halo to read it
      const claim = await table().update({ tried_at: now.toISOString() }).eq('id', source.id).lte('tried_at', new Date(due).toISOString()).select('id');
      if (claim.error) throw claim.error;
      if (!claim.data.length) return source;
    }
    let change: Partial<Source>;
    try {
      change = { busy: await read(deps, source.url, email, timezone), read_at: now.toISOString(), failing_since: null };
    } catch (e) {
      console.error(`Reading a calendar at ${source.company} failed:`, (e as Error).message);
      change = { failing_since: source.failing_since ?? now.toISOString() };
    }
    change.tried_at = now.toISOString();
    const saved = await table().update(change).eq('id', source.id).select('id');
    if (saved.error) throw saved.error;
    return { ...source, ...change };
  }));
}

/** When the person is busy elsewhere, and whether every calendar could be read. */
export async function busyTimes(deps: CalendarDeps, email: string, timezone: string, maxAge: number): Promise<{ checked: boolean; busy: Busy[] }> {
  const list = await sources(deps, email, timezone, maxAge);
  return { checked: list.every((s) => !s.failing_since), busy: list.flatMap((s) => s.busy) };
}

/** When the person is busy elsewhere, for the booking page. */
export const busyElsewhere = async (deps: CalendarDeps, account: { email: string; businessProfile: { timezone?: string } | null }, maxAge: number): Promise<Busy[]> =>
  (await busyTimes(deps, account.email, account.businessProfile?.timezone || 'UTC', maxAge)).busy;

export function calendarRoutes(app: Express, deps: CalendarDeps): void {
  const { db, now } = deps;
  const zoneOf = async (email: string) => (await db().account({ email }))?.businessProfile?.timezone || 'UTC';
  const feed = (email: string) => db().one<{ token: string }>('calendar_feeds', 'token', { user_email: email });
  const ownSource = async (email: string, id: string) => (/^[0-9a-f-]{36}$/.test(id) ? db().one<{ id: string }>('calendar_sources', 'id', { id, user_email: email }) : null);

  /** What the owner sees. Their pasted links stay on the server. */
  const overview = async (email: string, maxAge = LOOKING_MS): Promise<CalendarLinks> => {
    const [link, list] = await Promise.all([feed(email), zoneOf(email).then((zone) => sources(deps, email, zone, maxAge))]);
    const at = now().getTime();
    return {
      link: link && `/api/calendar/feed/${link.token}.ics`,
      sources: list.map((s) => {
        const soon = s.busy.filter(([start, end]) => end > at && start < at + SUMMARY_DAYS * DAY_MS);
        return {
          id: s.id, company: s.company, readAt: new Date(s.read_at).toISOString(), failing: !!s.failing_since,
          overdue: !!s.failing_since && at - Date.parse(s.failing_since) >= DAY_MS, count: soon.length, next: soon.slice(0, SUMMARY_TIMES),
        };
      }),
    };
  };

  app.get('/api/calendar', route(async (req, res) => { res.json(await overview(await currentEmail(req, deps))); }));

  // ---- Halo in another calendar ----

  app.post('/api/calendar/link', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    await rememberTimezone(deps, email, req.body?.timezone);
    const token = randomBytes(32).toString('base64url');
    const { error } = await db().client.from('calendar_feeds').insert({ user_email: email, token });
    if (error && error.code !== '23505') throw error;
    if (error && req.body?.replace === true) {
      const changed = await db().client.from('calendar_feeds').update({ token }).eq('user_email', email).select('user_email');
      if (changed.error) throw changed.error;
    }
    res.json(await overview(email));
  }));

  app.delete('/api/calendar/link', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const { error } = await db().client.from('calendar_feeds').delete().eq('user_email', email);
    if (error) throw error;
    res.json(await overview(email));
  }));

  /** Opened by Google, Apple or Outlook, which can't sign in. The address itself is the secret. */
  app.get('/api/calendar/feed/:file', route(async (req, res) => {
    const token = /^([\w-]{43})\.ics$/.exec(req.params.file)?.[1];
    const found = token && await db().one<{ user_email: string }>('calendar_feeds', 'user_email', { token });
    const account = found && await db().account({ email: found.user_email });
    if (!account) throw new HttpError(404, 'This calendar link is not in use.');
    sendEvents(res, feedEvents(account, now()), now(), account.businessProfile?.name ? `Halo, ${account.businessProfile.name}` : 'Halo');
  }));

  // ---- Busy times ----

  /** For the owner's own clash checks. Customers only ever see which times are free. */
  app.get('/api/calendar/busy', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    res.json(await busyTimes(deps, email, await zoneOf(email), LOOKING_MS));
  }));

  app.post('/api/calendar/sources', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const address = calendarAddress(req.body?.link);
    if ('error' in address) throw new HttpError(400, address.error);
    await db().limit('calendar-add', email, 30, 60 * 60);

    const { data, error } = await db().client.from('calendar_sources').select('slot,url').match({ user_email: email });
    if (error) throw error;
    const taken = data as Pick<Source, 'slot' | 'url'>[];
    if (taken.some((s) => s.url === address.url)) throw new HttpError(400, 'That calendar is already connected.');
    const slot = Array.from({ length: MAX_SOURCES }, (_, i) => i + 1).find((n) => !taken.some((s) => s.slot === n));
    if (!slot) throw new HttpError(400, 'You can connect up to three calendars. Remove one first.');

    const timezone = await rememberTimezone(deps, email, req.body?.timezone);
    const busy = await read(deps, address.url, email, timezone).catch(() => {
      throw new HttpError(400, `Halo couldn't read that calendar. Check that you copied the whole link from ${address.company}, then try again.`);
    });
    const at = now().toISOString();
    const added = await db().client.from('calendar_sources').insert({ user_email: email, slot, ...address, busy, read_at: at, tried_at: at });
    if (added.error?.code === '23505') throw new HttpError(409, 'Another calendar was added at the same time. Please try again.');
    if (added.error) throw new Error(`Saving a calendar failed: ${added.error.code}`); // The full error could hold the link
    res.status(201).json(await overview(email));
  }));

  app.post('/api/calendar/sources/:id/check', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    await db().limit('calendar-check', email, 60, 60 * 60);
    if (!await ownSource(email, req.params.id)) throw new HttpError(404, 'That calendar is no longer connected.');
    res.json(await overview(email, 0));
  }));

  app.delete('/api/calendar/sources/:id', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    if (await ownSource(email, req.params.id)) {
      const { error } = await db().client.from('calendar_sources').delete().eq('id', req.params.id).eq('user_email', email);
      if (error) throw error;
    }
    res.json(await overview(email));
  }));

  // ---- One event ----

  app.get('/api/calendar/visits/:id/:date', route(async (req, res) => {
    const account = await db().account({ email: await currentEmail(req, deps) });
    const { id, date } = req.params;
    const appt = account?.appointments.find((a) => a.id === id);
    if (!account?.businessProfile || !appt || appt.status === 'CANCELLED' || !occursOn(appt, date) || resolvedVisits(account.appointments)(appt, date)) throw new HttpError(404, 'This appointment is no longer in Halo.');
    sendEvents(res, [ownerEvent({ ...appt, date }, account.businessProfile, account.businessProfile.timezone || (isTimeZone(req.query.zone) ? req.query.zone : 'UTC'))], now());
  }));

  /** For the customer who just booked. Only visits booked online have an ID that can't be guessed. */
  app.get('/api/public/book/:slug/visits/:id', route(async (req, res) => {
    const account = await db().account({ booking_slug: req.params.slug });
    const appt = account?.appointments.find((a) => a.id === req.params.id && a.source === 'ONLINE');
    const business = account?.businessProfile;
    if (!business || !appt || appt.status === 'CANCELLED') throw new HttpError(404, 'This visit is no longer booked.');
    sendEvents(res, [customerEvent({
      id: appt.id, service: business.services.find((s) => s.id === appt.serviceId)?.name ?? 'Appointment', business: business.name,
      date: appt.date, time: appt.time, durationMin: durationOf(appt, business.services), timezone: business.timezone || 'UTC',
    })], now());
  }));
}
