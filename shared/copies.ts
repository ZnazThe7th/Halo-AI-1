import { LISTS, type AccountData } from './merge.js';

const missingFrom = <T extends { id: string }>(copy: T[]) => { const ids = new Set(copy.map((x) => x.id)); return (x: T) => !ids.has(x.id); };

/** Work for a shared team isn't undone: what is there now stays, and only what has gone missing comes back. */
function keepTeamWork<T extends { id: string; team?: string }>(now: T[], back: T[]): T[] {
  const current = new Map(now.map((x) => [x.id, x]));
  const kept = back.map((x) => { const c = current.get(x.id); return c && (c.team || x.team) ? c : x; });
  return [...kept, ...now.filter((x) => x.team).filter(missingFrom(back))];
}

/** Goes back to an earlier copy, keeping what customers did since: their online bookings and ratings. */
export function restoreCopy(current: AccountData, copy: Partial<AccountData>): AccountData {
  const back: AccountData = { ...current, businessProfile: copy.businessProfile ?? current.businessProfile };
  // A copy made before a list existed says nothing about it.
  for (const list of LISTS) if (Array.isArray(copy[list])) Object.assign(back, { [list]: copy[list] });

  const booked = current.appointments.filter((a) => a.source === 'ONLINE').filter(missingFrom(back.appointments));
  const theirs = new Set(booked.flatMap((a) => a.clientIds ?? [a.clientId]));
  return {
    ...back,
    timeEntries: keepTeamWork(current.timeEntries, back.timeEntries),
    expenses: keepTeamWork(current.expenses, back.expenses),
    appointments: [...back.appointments, ...booked],
    clients: [...back.clients, ...current.clients.filter((c) => theirs.has(c.id)).filter(missingFrom(back.clients))],
    ratings: [...back.ratings, ...current.ratings.filter(missingFrom(back.ratings))],
  };
}
