/** The only place Halo decides what is on the calendar and which times are free. */
import type { Appointment, BusinessProfile, Service } from '../types.js';

const SLOT_STEP_MIN = 30;
/** Customers can book this far ahead. */
export const MAX_DAYS_AHEAD = 90;
/** The booking page shows two weeks at a time. */
export const DAYS_SHOWN = 14;
const DAY_MS = 86_400_000;

/** Noon avoids daylight-saving edges when counting days. */
const noon = (date: string) => new Date(`${date}T12:00:00`);
export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const toTime = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export const addDays = (date: string, days: number): string => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

export function occursOn(appt: Appointment, date: string): boolean {
  if (appt.date === date) return true;
  const rule = appt.recurrence;
  if (!rule || date < appt.date || (rule.endDate && date > rule.endDate)) return false;

  const start = noon(appt.date);
  const target = noon(date);
  const interval = rule.interval || 1;

  if (rule.frequency === 'MONTHLY') {
    if (target.getDate() !== start.getDate()) return false;
    const months = (target.getFullYear() - start.getFullYear()) * 12 + target.getMonth() - start.getMonth();
    return months % interval === 0;
  }

  const days = rule.daysOfWeek?.length ? rule.daysOfWeek : [start.getDay()];
  if (!days.includes(target.getDay())) return false;
  const weekStart = (d: Date) => { const w = new Date(d); w.setDate(w.getDate() - w.getDay()); return w.getTime(); };
  return Math.round((weekStart(target) - weekStart(start)) / (7 * DAY_MS)) % interval === 0;
}

/** Completing or cancelling one visit of a repeating appointment stores a separate copy for that day. */
const isSingleVisit = (a: Appointment) => !a.recurrence && /_(completed|cancelled)$/.test(a.id);
const visitKey = (a: Appointment, date: string) => `${date}_${a.time}_${a.serviceId}_${a.clientName}`;

/** Finds which days of repeating appointments were already completed or cancelled on their own. */
export function resolvedVisits(appointments: Appointment[]) {
  const keys = new Set(appointments.filter(isSingleVisit).map((a) => visitKey(a, a.date)));
  return (appt: Appointment, date: string) => !!appt.recurrence && keys.has(visitKey(appt, date));
}

/** Everything on one day, earliest first. Repeating appointments are returned with that day's date. */
export function appointmentsOn(appointments: Appointment[], date: string): Appointment[] {
  const resolved = resolvedVisits(appointments);
  return appointments
    .filter((a) => occursOn(a, date) && !resolved(a, date))
    .map((a) => (a.date === date ? a : { ...a, date }))
    .sort((a, b) => a.time.localeCompare(b.time));
}

export function durationOf(appt: Appointment, services: Service[]): number {
  const service = services.find((s) => s.id === appt.serviceId);
  if (service) return service.durationMin;
  return appt.eventType && appt.eventType !== 'APPOINTMENT' ? 30 : 60;
}

/** Making one of these is slow, and calendars need thousands of answers from the same few. */
const clocks = new Map<string, Intl.DateTimeFormat>();
function clockIn(timeZone: string): Intl.DateTimeFormat {
  const known = clocks.get(timeZone);
  if (known) return known;
  const made = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  clocks.set(timeZone, made);
  return made;
}

export function zonedNow(now: Date, timeZone: string): { date: string; minutes: number } {
  const parts = Object.fromEntries(clockIn(timeZone).formatToParts(now).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function isRealDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

export interface SlotQuery {
  business: BusinessProfile;
  appointments: Appointment[];
  service: Service;
  date: string;
  now: Date;
  /** When the person is busy in their other calendars, as exact moments in milliseconds. */
  busy?: [start: number, end: number][];
}

/** Busy times that fall on a day, in minutes after its midnight. */
export function busyOn(busy: [number, number][], date: string, timeZone: string) {
  const near = Date.parse(date);
  return busy.filter(([start, end]) => start < near + 2 * DAY_MS && end > near - DAY_MS).flatMap(([start, end]) => {
    const from = zonedNow(new Date(start), timeZone);
    const to = zonedNow(new Date(Math.ceil(end / 60_000) * 60_000), timeZone);
    if (from.date > date || to.date < date) return [];
    return { start: from.date < date ? 0 : from.minutes, end: to.date > date ? 24 * 60 : to.minutes };
  });
}

/** Start times a customer can book: inside working hours, in the future and clashing with nothing. */
export function availableSlots({ business, appointments, service, date, now, busy: elsewhere = [] }: SlotQuery): string[] {
  if (!isRealDate(date)) return [];
  const timeZone = business.timezone || 'UTC';
  const today = zonedNow(now, timeZone);
  const daysAhead = (Date.parse(date) - Date.parse(today.date)) / DAY_MS;
  if (daysAhead < 0 || daysAhead > MAX_DAYS_AHEAD) return [];

  const busy = appointmentsOn(appointments, date)
    .filter((a) => a.status !== 'CANCELLED')
    .map((a) => { const start = toMinutes(a.time); return { start, end: start + durationOf(a, business.services) }; })
    .concat(busyOn(elsewhere, date, timeZone));
  const closes = toMinutes(business.workingHours.end);
  const slots: string[] = [];
  for (let start = toMinutes(business.workingHours.start); start + service.durationMin <= closes; start += SLOT_STEP_MIN) {
    if (daysAhead === 0 && start <= today.minutes) continue;
    if (busy.some((b) => start < b.end && start + service.durationMin > b.start)) continue;
    slots.push(toTime(start));
  }
  return slots;
}

/** The days with at least one time left, out of the two weeks starting at `from`. */
export function openDays({ from, ...query }: Omit<SlotQuery, 'date'> & { from: string }): string[] {
  if (!isRealDate(from)) return [];
  return Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(from, i)).filter((date) => availableSlots({ ...query, date }).length > 0);
}
