/** Halo's appointments as events other calendars understand: for the private link, for one event, and for the demo. */
import type { Appointment, BusinessProfile } from '../types.js';
import type { AccountData } from './merge.js';
import { addDays, appointmentsOn, durationOf, toMinutes, zonedNow } from './scheduling.js';

const DAYS_BACK = 30;
const DAYS_AHEAD = 365;
const MINUTE_MS = 60_000;
const LINE_BYTES = 75;
/** Events made from the owner's own appointments carry one of these, so Halo never mistakes them for other plans. */
export const OWN_EVENT = '@halo-assistant.app';
export const OWN_NOTE = 'Added from your Halo calendar.';
/** A visit someone booked elsewhere is a real plan, even if they run Halo themselves. */
const VISIT_EVENT = '@visit.halo-assistant.app';

/** `start` and `end` are exact moments, in milliseconds. */
export interface CalendarEvent { uid: string; title: string; start: number; end: number; tentative?: boolean; note?: string }

/** The exact moment of a local time. `minutes` counts from midnight. */
export function zonedToUtc(date: string, minutes: number, timeZone: string): number {
  const wanted = Date.parse(`${date}T00:00:00Z`) + minutes * MINUTE_MS;
  const offsetAt = (ms: number) => {
    const local = zonedNow(new Date(ms), timeZone);
    return Date.parse(`${local.date}T00:00:00Z`) + local.minutes * MINUTE_MS - ms;
  };
  // The clocks may change between the first guess and the answer
  return wanted - offsetAt(wanted - offsetAt(wanted));
}

const KINDS: Record<string, string> = { MEETING: 'Meeting', INTERVIEW: 'Interview', TASK: 'Task' };

/** Only the client and the service. Anything typed freely, such as notes or what a blocked time is for, stays in Halo. */
function titleOf(appt: Appointment, business: BusinessProfile): string {
  if (appt.status === 'BLOCKED') return 'Blocked time';
  const pending = appt.status === 'PENDING' ? ' (not confirmed)' : '';
  const kind = appt.eventType && KINDS[appt.eventType];
  if (kind) return kind + pending;
  const names = appt.clientNames && appt.clientNames.length > 1 ? appt.clientNames.join(', ') : appt.clientName;
  const service = business.services.find((s) => s.id === appt.serviceId)?.name ?? 'Appointment';
  return [names, service].filter(Boolean).join(', ') + pending;
}

/** `appt` has the date of the visit that is meant. */
export function ownerEvent(appt: Appointment, business: BusinessProfile, timeZone: string): CalendarEvent {
  const start = zonedToUtc(appt.date, toMinutes(appt.time), timeZone);
  return {
    uid: `${appt.id}${appt.recurrence ? `-${appt.date}` : ''}${OWN_EVENT}`, title: titleOf(appt, business),
    start, end: start + durationOf(appt, business.services) * MINUTE_MS, note: OWN_NOTE, ...(appt.status === 'PENDING' ? { tentative: true } : {}),
  };
}

export interface BookedVisit { id: string; service: string; business: string; date: string; time: string; durationMin: number; timezone: string }

/** What a customer saves after booking. */
export function customerEvent(v: BookedVisit): CalendarEvent {
  const start = zonedToUtc(v.date, toMinutes(v.time), v.timezone);
  return { uid: `${v.id}${VISIT_EVENT}`, title: `${v.service} at ${v.business}`, start, end: start + v.durationMin * MINUTE_MS };
}

/** Everything the private link shows, with each repeat as its own event. */
export function feedEvents(account: AccountData, now: Date): CalendarEvent[] {
  const business = account.businessProfile;
  if (!business) return [];
  const zone = business.timezone || 'UTC';
  const appointments = account.appointments.filter((a) => a.date && a.time);
  const first = addDays(zonedNow(now, zone).date, -DAYS_BACK);
  const last = addDays(first, DAYS_BACK + DAYS_AHEAD);
  // Most appointments happen once. Only the repeats, and what may replace one of their visits, need a look at every day.
  const repeats = appointments.filter((a) => a.recurrence);
  const settled = appointments.filter((a) => /_(completed|cancelled)$/.test(a.id));
  const days = repeats.length ? Array.from({ length: DAYS_BACK + DAYS_AHEAD + 1 }, (_, i) => addDays(first, i)) : [];
  return [
    ...appointments.filter((a) => !a.recurrence && a.date >= first && a.date <= last),
    ...days.flatMap((date) => appointmentsOn([...repeats, ...settled.filter((a) => a.date === date)], date).filter((a) => a.recurrence)),
  ].filter((a) => a.status !== 'CANCELLED').map((a) => ownerEvent(a, business, zone));
}

const stamp = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
const escaped = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n');
const bytes = (char: string) => new TextEncoder().encode(char).length;

/** Calendars expect long lines to continue on the next one, after a space. */
function folded(line: string): string {
  let out = '';
  let used = 0;
  for (const char of line) {
    const size = bytes(char);
    if (used + size > LINE_BYTES) { out += '\r\n '; used = 1; }
    out += char;
    used += size;
  }
  return out;
}

/** A calendar file (.ics). With a name, it is a calendar that is read again and again. */
export function eventsFile(events: CalendarEvent[], now: Date, name?: string): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Halo//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...(name ? [`X-WR-CALNAME:${escaped(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'] : []),
    ...events.flatMap((e) => [
      'BEGIN:VEVENT', `UID:${escaped(e.uid)}`, `DTSTAMP:${stamp(now.getTime())}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(e.end)}`,
      `SUMMARY:${escaped(e.title)}`, ...(e.note ? [`DESCRIPTION:${escaped(e.note)}`] : []), `STATUS:${e.tentative ? 'TENTATIVE' : 'CONFIRMED'}`, 'TRANSP:OPAQUE', 'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].map((line) => `${folded(line)}\r\n`).join('');
}

export const googleLink = (e: CalendarEvent): string =>
  `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${stamp(e.start)}/${stamp(e.end)}`, ...(e.note ? { details: e.note } : {}) })}`;
