import { LISTS, type AccountData } from './merge.js';

const missingFrom = <T extends { id: string }>(copy: T[]) => { const ids = new Set(copy.map((x) => x.id)); return (x: T) => !ids.has(x.id); };

/** Goes back to an earlier copy, keeping what customers did since: their online bookings and ratings. */
export function restoreCopy(current: AccountData, copy: Partial<AccountData>): AccountData {
  const back: AccountData = { ...current, businessProfile: copy.businessProfile ?? current.businessProfile };
  // A copy made before a list existed says nothing about it.
  for (const list of LISTS) if (Array.isArray(copy[list])) Object.assign(back, { [list]: copy[list] });

  const booked = current.appointments.filter((a) => a.source === 'ONLINE').filter(missingFrom(back.appointments));
  const theirs = new Set(booked.flatMap((a) => a.clientIds ?? [a.clientId]));
  return {
    ...back,
    appointments: [...back.appointments, ...booked],
    clients: [...back.clients, ...current.clients.filter((c) => theirs.has(c.id)).filter(missingFrom(back.clients))],
    ratings: [...back.ratings, ...current.ratings.filter(missingFrom(back.ratings))],
  };
}
