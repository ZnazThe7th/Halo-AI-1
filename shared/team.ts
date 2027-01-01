/** A team shared by several people: what is shared, what it is worth and who may see it. */
import type { Expense, TaskType, TimeEntry } from '../types.js';
import type { AccountData } from './merge.js';
import { isRunning, minutesWorked, taskPay } from './tasks.js';

/** The team's tasks and rates from one moment until the next list. Older lists are kept, so past work keeps its price. */
export interface RateList { from: string; tasks: TaskType[]; roundUp: boolean }
export const MAX_PEOPLE = 25;
/** With fewer, taking your own amount off the total gives away someone else's. */
export const TOTALS_NEED = 3;

/** The team as the signed-in person knows it. Says nothing about colleagues. */
export interface MyTeam { id: string; name: string; role: 'owner' | 'member'; owner: string; people: number; rates: RateList[] }

export interface SharedTask { id: string; task: string; client?: string; date: string; startedAt: string; finishedAt: string; minutes: number; amount: number }
export interface SharedExpense { id: string; name: string; category: string; date: string; amount: number }
export interface SharedWork { tasks: SharedTask[]; expenses: SharedExpense[] }
export interface TeamPerson { email: string; name: string; active: boolean; owner: boolean; work: SharedWork }

export interface Totals { minutes: number; earned: number; spent: number }
export interface PersonMonth extends Totals, SharedWork { email: string; name: string; active: boolean; owner: boolean }
export interface TeamMonth { month: string; totals: Totals; people: PersonMonth[] }

const sum = (amounts: number[]) => Math.round(amounts.reduce((t, n) => t + n, 0) * 100) / 100;

// ---- Rates ----

export const currentRates = (rates: RateList[]): RateList => rates[rates.length - 1];

/** Adds a new list, or returns the same lists when nothing is different. */
export function addRates(rates: RateList[], { tasks, roundUp }: Omit<RateList, 'from'>, now: Date): RateList[] {
  const last = currentRates(rates);
  if (last && last.roundUp === roundUp && JSON.stringify(last.tasks) === JSON.stringify(tasks)) return rates;
  return [...rates, { from: now.toISOString(), tasks, roundUp }];
}

/** The entry as the team counts it: the name, rate and rounding from when it started. Null if the team never had the task. */
export function atTeamRate(entry: TimeEntry, rates: RateList[]): TimeEntry | null {
  const started = new Date(entry.startedAt).getTime();
  const at = Math.max(0, rates.filter((r) => new Date(r.from).getTime() <= started).length - 1);
  const has = (r: RateList) => r.tasks.some((t) => t.id === entry.taskTypeId);
  // Someone without a connection can start a task that has just been added or removed
  const list = rates[at] && has(rates[at]) ? rates[at] : rates.slice(0, at).filter(has).at(-1) ?? rates.slice(at + 1).find(has);
  const type = list?.tasks.find((t) => t.id === entry.taskTypeId);
  if (!list || !type) return null;
  return { ...entry, task: type.name, rate: type.rate, roundUp: list.roundUp || undefined };
}

/** Keeps a person's own screens in step with the team. Returns the same list when nothing differs. */
export function priceOwn(entries: TimeEntry[], team: Pick<MyTeam, 'id' | 'rates'>): TimeEntry[] {
  let changed = false;
  const priced = entries.map((e) => {
    const p = e.team === team.id && !e.personal ? atTeamRate(e, team.rates) : null;
    if (!p || (p.rate === e.rate && p.task === e.task && !p.roundUp === !e.roundUp)) return e;
    changed = true;
    return p;
  });
  return changed ? priced : entries;
}

// ---- What is shared ----

const isText = (x: unknown): x is string => typeof x === 'string';
const isDay = (x: unknown): x is string => isText(x) && /^\d{4}-\d{2}-\d{2}$/.test(x);
const short = (x: unknown) => (isText(x) && x.trim() ? x.trim().slice(0, 120) : undefined);

/** Everything one person shares with the team. Accounts hold whatever a device sent, so nothing in them is trusted. */
export function sharedWork({ timeEntries, expenses }: Pick<AccountData, 'timeEntries' | 'expenses'>, teamId: string, rates: RateList[]): SharedWork {
  const marked = <T extends { id: string; date: string; team?: string; personal?: boolean }>(list: T[]) =>
    (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object' && x.team === teamId && !x.personal && isText(x.id) && isDay(x.date));
  return {
    tasks: marked(timeEntries).flatMap((e): SharedTask[] => {
      const counted = isText(e.startedAt) && isText(e.finishedAt) && !isRunning(e) ? atTeamRate(e, rates) : null;
      const amount = counted ? taskPay(counted) : NaN;
      if (!counted || !Number.isFinite(amount)) return [];
      return [{ id: e.id, task: counted.task, client: short(e.client), date: e.date, startedAt: e.startedAt, finishedAt: e.finishedAt!, minutes: minutesWorked(counted), amount }];
    }),
    expenses: marked(expenses).filter((e) => Number.isFinite(e.amount)).map((e) => ({ id: e.id, name: short(e.name) ?? 'Expense', category: short(e.category) ?? 'Other', date: e.date, amount: e.amount })),
  };
}

/** What was kept when someone left always wins, so editing it later or rejoining changes nothing. */
export function withKept(kept: SharedWork | null, live: SharedWork): SharedWork {
  if (!kept) return live;
  const add = <T extends { id: string }>(a: T[], b: T[]) => { const ids = new Set(a.map((x) => x.id)); return [...a, ...b.filter((x) => !ids.has(x.id))]; };
  return { tasks: add(kept.tasks, live.tasks), expenses: add(kept.expenses, live.expenses) };
}

// ---- Totals ----

/** For the owner only. */
export function teamMonth(people: TeamPerson[], month: string): TeamMonth {
  const within = <T extends { date: string }>(list: T[]) => list.filter((x) => x.date.startsWith(`${month}-`)).sort((a, b) => b.date.localeCompare(a.date));
  const rows = people.map(({ work, ...p }): PersonMonth => {
    const [tasks, expenses] = [within(work.tasks), within(work.expenses)];
    return { ...p, tasks, expenses, minutes: sum(tasks.map((t) => t.minutes)), earned: sum(tasks.map((t) => t.amount)), spent: sum(expenses.map((e) => e.amount)) };
  }).filter((p) => p.active || p.tasks.length || p.expenses.length)
    .sort((a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name));
  return { month, people: rows, totals: { minutes: sum(rows.map((p) => p.minutes)), earned: sum(rows.map((p) => p.earned)), spent: sum(rows.map((p) => p.spent)) } };
}

/** What everyone else in the team may see, or null while too few people have earned something. */
export const sharedTotals = (m: TeamMonth): Totals | null => (m.people.filter((p) => p.earned > 0).length >= TOTALS_NEED ? m.totals : null);

// ---- One entry ----

export type Whose = 'Business' | 'Team' | 'Not shared' | 'Personal';
/** In a team, anything without its mark is Not shared, such as work from before joining. */
export const whose = (x: Pick<Expense, 'personal' | 'team'>, teamId?: string): Whose => (x.personal ? 'Personal' : !teamId ? 'Business' : x.team === teamId ? 'Team' : 'Not shared');
/** What to store for a choice. */
export const markFor = (side: Whose, teamId?: string): Pick<Expense, 'personal' | 'team'> => ({ personal: side === 'Personal' || undefined, team: side === 'Team' ? teamId : undefined });
