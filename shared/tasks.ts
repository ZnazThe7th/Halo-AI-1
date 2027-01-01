/** The task clock: starting, finishing, fixing times and working out pay. */
import { toLocalDateStr } from '../constants.js';
import type { TaskType, TimeEntry } from '../types.js';

const STEP_MIN = 6;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const time = (iso: string) => new Date(iso).getTime();
export const isRunning = (e: TimeEntry): boolean => !e.finishedAt;
export const elapsedMs = (e: TimeEntry, now = new Date()): number => Math.max(0, (e.finishedAt ? time(e.finishedAt) : now.getTime()) - time(e.startedAt));

/** Whole minutes, as they are paid. A task still running counts up to `now`. */
export function minutesWorked(e: TimeEntry, now?: Date): number {
  const minutes = Math.floor(elapsedMs(e, now) / MINUTE);
  return e.roundUp ? Math.max(1, Math.ceil(minutes / STEP_MIN)) * STEP_MIN : minutes;
}

export const taskPay = (e: TimeEntry, now?: Date): number => Math.round((e.rate * minutesWorked(e, now) * 100) / 60) / 100;

/** A device with a slow clock must not finish a task before it started. */
export const finishTask = (e: TimeEntry, now: Date): TimeEntry => ({ ...e, finishedAt: new Date(Math.max(now.getTime(), time(e.startedAt))).toISOString() });

export interface NewTask { type: TaskType; client?: string; personal?: boolean; roundUp?: boolean; /** The shared firm it is for */ firm?: string }

/** Only one task runs at a time, so this finishes any other. */
export function startTask(entries: TimeEntry[], { type, client, personal, roundUp, firm }: NewTask, now: Date): TimeEntry[] {
  const started: TimeEntry = {
    id: crypto.randomUUID(), taskTypeId: type.id, task: type.name, rate: type.rate, client: client?.trim() || undefined,
    personal: personal || undefined, firm, roundUp: roundUp || undefined, date: toLocalDateStr(now), startedAt: now.toISOString(),
  };
  return [...entries.map((e) => (isRunning(e) ? finishTask(e, now) : e)), started];
}

export interface Times { date: string; start: string; finish: string }
const clockTime = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const timesOf = (e: TimeEntry): Times => ({ date: e.date, start: clockTime(e.startedAt), finish: e.finishedAt ? clockTime(e.finishedAt) : '' });

/** Applies typed times. An empty finish means still running, and a finish before the start means the next day. */
export function withTimes(e: TimeEntry, t: Times, now: Date): { entry: TimeEntry } | { error: string } {
  const before = timesOf(e);
  if (before.date === t.date && before.start === t.start && before.finish === t.finish) return { entry: e }; // Keep the seconds
  if (!t.date) return { error: 'Choose a date.' };
  if (!t.start) return { error: 'Enter a start time.' };
  const start = new Date(`${t.date}T${t.start}`);
  const finish = t.finish ? new Date(`${t.date}T${t.finish}`) : undefined;
  if (finish && finish < start) finish.setDate(finish.getDate() + 1);
  if (start > now) return { error: "That start time hasn't happened yet." };
  if (finish && finish > now) return { error: "That finish time hasn't happened yet." };
  return { entry: { ...e, date: t.date, startedAt: start.toISOString(), finishedAt: finish?.toISOString() } };
}

/** Long enough that it was probably left running by mistake. */
export const looksForgotten = (e: TimeEntry, now: Date): boolean => isRunning(e) && elapsedMs(e, now) >= DAY / 2;

/** 50 min, 1 h 5 min */
export function durationText(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ');
}

/** 00:50:12 */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
