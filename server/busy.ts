/** Reads other companies' calendars. Only start and end times ever leave this file. */
import ICAL from 'ical.js';
import { OWN_EVENT, OWN_NOTE, zonedToUtc } from '../shared/calendar.js';
import { zonedNow } from '../shared/scheduling.js';

const TIMEOUT_MS = 4000;
const MAX_BYTES = 15_000_000;
const MAX_REDIRECTS = 3;
const MAX_LINK = 2000;
const MAX_REPEATS = 20_000;
const DAY_MS = 86_400_000;

export type Company = 'Google' | 'Apple' | 'Outlook';
/** Start and end, as exact moments in milliseconds. */
export type Busy = [start: number, end: number];

// ---- The address ----

const OUTLOOK_HOSTS = ['outlook.live.com', 'outlook.office365.com', 'outlook.office.com'];
const WRONG_LINK = "That isn't a calendar link from Google, Apple or Outlook. Follow the steps to find yours.";

/** Halo fetches from these three and nowhere else, so a pasted address can't be used to reach anything private. */
function companyAt(url: URL): Company | null {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (url.hostname === 'calendar.google.com') return 'Google';
  if (OUTLOOK_HOSTS.includes(url.hostname)) return 'Outlook';
  return url.hostname.endsWith('.icloud.com') ? 'Apple' : null;
}

export function calendarAddress(pasted: unknown): { url: string; company: Company } | { error: string } {
  const text = typeof pasted === 'string' ? pasted.trim().replace(/^webcals?:\/\//i, 'https://') : '';
  if (!text || text.length > MAX_LINK || !URL.canParse(text)) return { error: text ? WRONG_LINK : 'Paste your calendar link.' };
  const url = new URL(text);
  if (url.pathname.startsWith('/api/calendar/feed/')) return { error: "That's your own Halo link. Here you need the link from your other calendar." };
  const company = companyAt(url);
  if (!company) return { error: WRONG_LINK };
  if (company === 'Google' && !/^\/calendar\/ical\/.+\.ics$/.test(url.pathname)) return { error: 'In Google Calendar, copy the link called "Secret address in iCal format".' };
  if (company === 'Outlook' && !url.pathname.endsWith('.ics')) return { error: 'Outlook gives two links. Copy the ICS one.' };
  return { url: url.href, company };
}

/** Never holds the link, because these end up in logs. */
class Unreadable extends Error {}

async function follow(link: string, fetcher: typeof fetch, signal: AbortSignal): Promise<string> {
  let url = new URL(link);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (!companyAt(url)) throw new Unreadable('The calendar sent Halo somewhere else.');
    const res = await fetcher(url.href, { redirect: 'manual', signal, headers: { accept: 'text/calendar' } });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next && URL.canParse(next, url)) { void res.body?.cancel(); url = new URL(next, url); continue; }
    if (!res.ok || !res.body) throw new Unreadable(`The calendar answered with ${res.status}.`);
    const reader = res.body.getReader();
    signal.addEventListener('abort', () => void reader.cancel().catch(() => {}));
    const parts: Uint8Array[] = [];
    let size = 0;
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.length;
      if (size > MAX_BYTES) { void reader.cancel(); throw new Unreadable('The calendar is too large.'); }
      parts.push(part.value);
    }
    if (signal.aborted) break;
    return Buffer.concat(parts).toString('utf8');
  }
  throw new Unreadable('The calendar took too long.');
}

export async function download(link: string, fetcher: typeof fetch = fetch, timeout = TIMEOUT_MS): Promise<string> {
  try {
    return await follow(link, fetcher, AbortSignal.timeout(timeout));
  } catch (e) {
    throw e instanceof Unreadable ? e : new Unreadable("The calendar couldn't be reached.");
  }
}

// ---- The times ----

export interface Reading {
  from: number;
  to: number;
  /** For whole days, and times that don't name a time zone. */
  timezone: string;
  /** The owner's address, to know which invitations they declined. */
  email: string;
}

interface Zone { toMs(t: ICAL.Time): number; toLocal(ms: number): { date: string; minutes: number } }
const two = (n: number) => String(n).padStart(2, '0');
/** Close enough to tell whether an exact answer is worth working out. */
const roughly = (t: ICAL.Time) => Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute);
const dateOf = (t: ICAL.Time) => `${String(t.year).padStart(4, '0')}-${two(t.month)}-${two(t.day)}`;

const named = (timezone: string): Zone => ({
  toMs: (t) => zonedToUtc(dateOf(t), t.isDate ? 0 : t.hour * 60 + t.minute, timezone),
  toLocal: (ms) => zonedNow(new Date(ms), timezone),
});
/** A zone the calendar describes itself, such as Outlook's "Eastern Standard Time". */
const described = (zone: ICAL.Timezone): Zone => ({
  toMs: (t) => { const at = t.clone(); at.zone = zone; return at.toUnixTime() * 1000; },
  toLocal: (ms) => { const t = ICAL.Time.fromJSDate(new Date(ms), true).convertToZone(zone); return { date: dateOf(t), minutes: t.hour * 60 + t.minute }; },
});
const isKnown = (timezone: string) => { try { new Intl.DateTimeFormat('en', { timeZone: timezone }); return true; } catch { return false; } };

const blocks = (text: string, kind: string) => text.match(new RegExp(`^BEGIN:${kind}\\r?\\n[\\s\\S]*?^END:${kind}`, 'gm')) ?? [];
const parse = (block: string) => new ICAL.Component(ICAL.parse(`BEGIN:VCALENDAR\r\n${block}\r\nEND:VCALENDAR`) as never).getFirstSubcomponent(/^BEGIN:(\w+)/.exec(block)![1].toLowerCase())!;
const dayIn = (block: string, field: string) => new RegExp(`^${field}[;:][^\\r\\n]*?(\\d{8})(?:T|\\r|$)`, 'm').exec(block)?.[1];

/** Most of a calendar is the past. Setting that aside without reading it closely keeps a large calendar quick. */
function mayMatter(block: string, from: string, to: string): boolean {
  const until = /^RRULE:.*UNTIL=(\d{8})/m.exec(block)?.[1];
  if (/^RRULE/m.test(block)) return !until || until >= from || /^RDATE/m.test(block);
  if (/^RDATE/m.test(block) || /^DURATION:.*(\d[DW]|\d{3}[HM])/m.test(block)) return true;
  const days = ['DTSTART', 'DTEND', 'RECURRENCE-ID'].flatMap((f) => dayIn(block, f) ?? []);
  return !days.length || (days.some((d) => d >= from) && days.some((d) => d <= to));
}

function isFree(event: ICAL.Component, me: Set<string>): boolean {
  const word = (name: string) => String(event.getFirstPropertyValue(name) ?? '').toUpperCase();
  const mark = word('x-microsoft-cdo-busystatus');
  if (word('status') === 'CANCELLED' || word('transp') === 'TRANSPARENT' || mark === 'FREE' || mark === 'WORKINGELSEWHERE') return true;
  if (String(event.getFirstPropertyValue('uid')).endsWith(OWN_EVENT) || String(event.getFirstPropertyValue('description')).includes(OWN_NOTE)) return true;
  const wholeDay = (event.getFirstPropertyValue('dtstart') as ICAL.Time).isDate;
  if (wholeDay && word('transp') !== 'OPAQUE' && !mark) return true;
  return event.getAllProperties('attendee').some((a) => String(a.getParameter('partstat')).toUpperCase() === 'DECLINED' && me.has(String(a.getFirstValue()).replace(/^mailto:/i, '').toLowerCase()));
}

/** When an event is, in the range. `moved` holds the visits of a repeat that are described on their own. */
function* timesOf(event: ICAL.Component, zoneOf: (p: ICAL.Property) => Zone, { from, to }: Reading, moved: Set<number>): Generator<Busy> {
  const startsAt = event.getFirstProperty('dtstart')!;
  const first = startsAt.getFirstValue() as ICAL.Time;
  const zone = zoneOf(startsAt);
  const endsAt = event.getFirstProperty('dtend');
  const length = event.getFirstPropertyValue('duration') as ICAL.Duration | null;
  const days = !first.isDate ? 0 : endsAt ? (endsAt.getFirstValue() as ICAL.Time).subtractDate(first).toSeconds() * 1000 / DAY_MS : length ? length.toSeconds() * 1000 / DAY_MS : 1;
  const ms = first.isDate ? 0 : endsAt ? zoneOf(endsAt).toMs(endsAt.getFirstValue() as ICAL.Time) - zone.toMs(first) : (length?.toSeconds() ?? 0) * 1000;
  const endOf = (t: ICAL.Time, start: number) => { if (!first.isDate) return start + ms; const end = t.clone(); end.adjust(days, 0, 0, 0); return zone.toMs(end); };

  const skipped = new Set(moved);
  const skippedDays = new Set<string>();
  const each = (name: string) => event.getAllProperties(name).flatMap((p) => p.getValues().map((v) => ({ time: ((v as ICAL.Period).start ?? v) as ICAL.Time, zone: zoneOf(p) })));
  for (const { time, zone: z } of each('exdate')) { if (time.isDate) skippedDays.add(dateOf(time)); else skipped.add(z.toMs(time)); }
  const visit = function* (t: ICAL.Time, z: Zone): Generator<Busy> {
    const start = z.toMs(t);
    const end = endOf(t, start);
    if (end > start && end > from && start < to && !skipped.has(start) && !skippedDays.has(dateOf(t))) yield [start, end];
  };

  yield* visit(first, zone);
  for (const { time, zone: z } of each('rdate')) yield* visit(time, z);
  for (const property of event.getAllProperties('rrule')) {
    const rule = (property.getFirstValue() as ICAL.Recur).clone();
    // The end of a repeat is an exact moment, but visits are counted in local time
    if (rule.until && !rule.until.isDate && rule.until.zone === ICAL.Timezone.utcTimezone) {
      const last = zone.toLocal(rule.until.toUnixTime() * 1000);
      rule.until = ICAL.Time.fromDateTimeString(`${last.date}T${two(Math.floor(last.minutes / 60))}:${two(last.minutes % 60)}:59`);
    }
    // A repeat that began years ago picks up near the range, on the same rhythm
    const start = first.clone();
    const step = rule.freq === 'DAILY' ? rule.interval : rule.freq === 'WEEKLY' ? rule.interval * 7 : 0;
    const behind = Math.floor((from - roughly(first) - ms) / DAY_MS) - days - 2;
    if (!rule.count && step > 0 && behind > step) start.adjust(Math.floor(behind / step) * step, 0, 0, 0);
    const visits = rule.iterator(start);
    for (let i = 0; ; i++) {
      if (i > MAX_REPEATS) throw new Unreadable('An event repeats too often.');
      const t = visits.next();
      if (!t || roughly(t) > to + DAY_MS) break;
      if (roughly(t) > from - ms - (days + 1) * DAY_MS) yield* visit(t, zone);
    }
  }
}

/** When someone is busy, from a calendar file. Overlapping times are joined, and nothing else about the events is returned. */
export function readBusy(text: string, reading: Reading): Busy[] {
  if (!/^\s*BEGIN:VCALENDAR/.test(text) || !/^END:VCALENDAR/m.test(text)) throw new Unreadable("That link isn't a calendar.");
  const zones = new Map<string, Zone>();
  const own = named(reading.timezone);
  for (const block of blocks(text, 'VTIMEZONE')) {
    try { const component = parse(block); zones.set(String(component.getFirstPropertyValue('tzid')), described(new ICAL.Timezone(component))); } catch { /* Times in it count as the owner's own zone */ }
  }
  const zoneOf = (property: ICAL.Property): Zone => {
    const value = property.getFirstValue() as ICAL.Time;
    if (!value?.isDate && (value as unknown as ICAL.Period)?.start === undefined && value?.zone === ICAL.Timezone.utcTimezone) return named('UTC');
    const id = property.getParameter('tzid');
    if (typeof id !== 'string') return own;
    if (isKnown(id)) return named(id);
    return zones.get(id) ?? own;
  };

  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
  const [from, to] = [day(reading.from - 2 * DAY_MS), day(reading.to + 2 * DAY_MS)];
  const events = blocks(text, 'VEVENT').filter((b) => mayMatter(b, from, to)).flatMap((b) => {
    try { const event = parse(b); return (event.getFirstPropertyValue('dtstart') as ICAL.Time)?.day ? [event] : []; } catch { return []; }
  });
  const moved = new Map<unknown, Set<number>>();
  for (const event of events) {
    const original = event.getFirstProperty('recurrence-id');
    if (!original) continue;
    const uid = event.getFirstPropertyValue('uid');
    moved.set(uid, (moved.get(uid) ?? new Set()).add(zoneOf(original).toMs(original.getFirstValue() as ICAL.Time)));
  }

  const name = /^X-WR-CALNAME:(\S+@\S+)\s*$/m.exec(text)?.[1];
  const me = new Set([reading.email, name ?? ''].map((e) => e.toLowerCase()));
  const found = events.flatMap((event) => {
    try {
      if (isFree(event, me)) return [];
      return [...timesOf(event, zoneOf, reading, event.hasProperty('recurrence-id') ? new Set() : moved.get(event.getFirstPropertyValue('uid')) ?? new Set())];
    } catch { return []; }
  }).sort((a, b) => a[0] - b[0]);

  const joined: Busy[] = [];
  for (const [start, end] of found) {
    const last = joined.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else joined.push([start, end]);
  }
  return joined;
}
