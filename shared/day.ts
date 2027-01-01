/** How one day reads from top to bottom: what is done, where "now" is, what is next and what is free. */
import type { Appointment, AppointmentStatus, BusinessProfile } from '../types.js';
import { addDays, appointmentsOn, durationOf, toMinutes, toTime } from './scheduling.js';

const LONG_GAP_MIN = 60;
const WORTH_FILLING_MIN = 30;
const LOOK_AHEAD_DAYS = 90;

/** overdue: the time has passed but it was never marked as completed. */
export type VisitState = 'done' | 'cancelled' | 'blocked' | 'overdue' | 'now' | 'next' | 'later';
export type DayRow =
  | { kind: 'visit'; appt: Appointment; state: VisitState; end: string; startsIn: number; focus: boolean }
  /** Nothing is happening now. Without `freeUntil`, the rest of the day is free. */
  | { kind: 'now'; freeUntil?: string; suggest: boolean }
  | { kind: 'gap'; from: string; to: string };

/** `visits` are one day's appointments, earliest first. `now` is minutes after midnight on that day. */
export function dayPlan(visits: Appointment[], business: BusinessProfile, now: number): DayRow[] {
  const all = visits.map((appt) => {
    const start = toMinutes(appt.time);
    return { appt, start, end: start + durationOf(appt, business.services) };
  });
  if (!all.length) return [];

  const open = (a: Appointment) => a.status === 'CONFIRMED' || a.status === 'PENDING';
  const busy = all.filter((v) => v.appt.status !== 'CANCELLED');
  const current = all.find((v) => open(v.appt) && v.start <= now && now < v.end);
  const next = all.find((v) => open(v.appt) && v.start > now);
  const focus = current ?? next;

  const rows: (DayRow & { at: number })[] = all.map(({ appt, start, end }) => {
    const state: VisitState = appt.status === 'COMPLETED' ? 'done' : appt.status === 'CANCELLED' ? 'cancelled' : appt.status === 'BLOCKED' ? 'blocked'
      : end <= now ? 'overdue' : start <= now ? 'now' : appt === next?.appt ? 'next' : 'later';
    return { kind: 'visit', at: start, appt, state, end: toTime(end), startsIn: start - now, focus: appt === focus?.appt };
  });

  // One suggestion a day is enough: the free time now, or else the next long gap.
  let suggested = false;
  const inProgress = busy.some((v) => v.appt.status !== 'COMPLETED' && v.start <= now && now < v.end);
  if (!inProgress) {
    const until = busy.find((v) => v.start > now)?.start;
    const since = Math.max(0, ...busy.filter((v) => v.end <= now).map((v) => v.end));
    suggested = until === undefined
      ? toMinutes(business.workingHours.end) - now >= LONG_GAP_MIN
      : until - since >= LONG_GAP_MIN && until - now >= WORTH_FILLING_MIN;
    rows.push({ kind: 'now', at: now, suggest: suggested, ...(until === undefined ? {} : { freeUntil: toTime(until) }) });
  }
  let freeFrom = 0;
  for (const v of busy) {
    if (!suggested && freeFrom >= now && v.start - freeFrom >= LONG_GAP_MIN) {
      rows.push({ kind: 'gap', at: freeFrom, from: toTime(freeFrom), to: toTime(v.start) });
      suggested = true;
    }
    freeFrom = Math.max(freeFrom, v.end);
  }
  // At the same minute, "now" comes before a visit that is about to start, and a gap after the one that just ended.
  return rows.sort((a, b) => a.at - b.at || Number(b.kind === 'now') - Number(a.kind === 'now')).map(({ at: _at, ...row }) => row as DayRow);
}

export function inWords(minutes: number): string {
  const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (minutes < 60) return count(minutes, 'minute');
  return count(Math.floor(minutes / 60), 'hour') + (minutes % 60 ? ` ${minutes % 60} min` : '');
}

/** Completes or cancels one visit. For a repeating appointment that is a separate copy, so the others stay as they are. */
export function settleVisit(appt: Appointment, status: AppointmentStatus.COMPLETED | AppointmentStatus.CANCELLED): { appt: Appointment; isNew: boolean } {
  if (!appt.recurrence) return { isNew: false, appt: { ...appt, status } };
  const { recurrence: _recurrence, ...visit } = appt;
  return { isNew: true, appt: { ...visit, id: `${crypto.randomUUID()}_${status.toLowerCase()}`, status } };
}

/** The next few entries after today, with each repeat on its own day. */
export function upcomingVisits(appointments: Appointment[], today: string, count: number): Appointment[] {
  const found: Appointment[] = [];
  for (let i = 1; i <= LOOK_AHEAD_DAYS && found.length < count; i++) {
    found.push(...appointmentsOn(appointments, addDays(today, i)).filter((a) => a.status !== 'CANCELLED' && a.status !== 'COMPLETED'));
  }
  return found.slice(0, count);
}
