/** Combines two people's changes to one account, so neither overwrites the other. */
import type { Appointment, BonusEntry, BusinessProfile, Client, ClientRating, Expense, TimeEntry } from '../types.js';

export interface AccountData {
  businessProfile: BusinessProfile | null;
  clients: Client[];
  appointments: Appointment[];
  expenses: Expense[];
  ratings: ClientRating[];
  bonusEntries: BonusEntry[];
  timeEntries: TimeEntry[];
}

export const LISTS = ['clients', 'appointments', 'expenses', 'ratings', 'bonusEntries', 'timeEntries'] as const;

/** Lists that tabs and device copies from before an update don't have. Missing means unchanged, never emptied. */
const NEWER: readonly string[] = ['timeEntries'];
/** Whether every list is there, allowing for data from an older version. */
export const hasLists = (d: Partial<Record<keyof AccountData, unknown>>): boolean =>
  LISTS.every((l) => Array.isArray(d[l]) || (d[l] === undefined && NEWER.includes(l)));

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]));
}

function mergeList<T extends { id: string }>(base: T[], local: T[], remote: T[]): T[] {
  const [b, l, r] = [base, local, remote].map((list) => new Map(list.map((x) => [x.id, x])));
  const changedLocally = (id: string) => !same(b.get(id), l.get(id));
  const result: T[] = [];
  for (const item of remote) {
    if (!changedLocally(item.id)) result.push(item);
    else if (l.has(item.id)) result.push(l.get(item.id)!);
  }
  // Added here, or edited here after being deleted elsewhere.
  for (const item of local) if (!r.has(item.id) && changedLocally(item.id)) result.push(item);
  return result;
}

/** `base` is the last copy both sides agreed on. If both changed the same record, `local` wins. */
export function mergeAccount(base: AccountData, local: AccountData, remote: AccountData): AccountData {
  const [b, l, r] = [base, local, remote].map((d) => (d.businessProfile ?? {}) as unknown as Record<string, unknown>);
  const profile: Record<string, unknown> = { ...r };
  for (const key of new Set([...Object.keys(b), ...Object.keys(l)])) if (!same(b[key], l[key])) profile[key] = l[key];

  const merged = { businessProfile: local.businessProfile || remote.businessProfile ? profile : null } as unknown as Record<string, unknown>;
  for (const list of LISTS) {
    merged[list] = mergeList(base[list] as { id: string }[], local[list] as { id: string }[], remote[list] as { id: string }[]);
  }
  return merged as unknown as AccountData;
}
