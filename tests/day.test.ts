import { expect, test } from 'vitest';
import { dayPlan, inWords, settleVisit, upcomingVisits } from '../shared/day';
import { formatMoney } from '../constants';
import { studio } from './support/halo';

const business = { ...studio(), workingHours: { start: '09:00', end: '18:00' } } as any; // piano 60 min
const at = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const appt = (time: string, o: object = {}) => ({ id: time, clientId: 'c', clientName: 'Sam', serviceId: 'piano', date: '2027-01-05', time, status: 'CONFIRMED', ...o }) as any;
const plan = (now: string, ...visits: any[]) => dayPlan(visits, business, at(now)).map((r) =>
  r.kind === 'visit' ? `${r.appt.time} ${r.state}${r.focus ? '!' : ''}`
  : r.kind === 'now' ? `now ${r.freeUntil ?? 'rest'}${r.suggest ? ' fill' : ''}` : `gap ${r.from}-${r.to}`);

test('marks the finished visit, the free time now and the next visit', () => {
  expect(plan('10:20', appt('09:00'), appt('11:00'), appt('14:00'))).toEqual(['09:00 overdue', 'now 11:00 fill', '11:00 next!', '14:00 later']);
});

test('a visit in progress is the one in focus, and the next long gap is suggested', () => {
  expect(plan('11:20', appt('09:00', { status: 'COMPLETED' }), appt('11:00'), appt('14:00'))).toEqual(['09:00 done', '11:00 now!', 'gap 12:00-14:00', '14:00 next']);
});

test('gaps under an hour are not worth filling', () => {
  expect(plan('10:05', appt('09:00', { status: 'COMPLETED' }), appt('10:30'), appt('12:00'), appt('13:00'), appt('14:00'), appt('15:00'), appt('16:00'), appt('17:00')))
    .toEqual(['09:00 done', 'now 10:30', '10:30 next!', '12:00 later', '13:00 later', '14:00 later', '15:00 later', '16:00 later', '17:00 later']);
});

test('cancelled visits free their time, and blocked time is never the next visit', () => {
  expect(plan('09:00', appt('10:00', { status: 'CANCELLED' }), appt('11:00', { status: 'BLOCKED' }), appt('12:00'))).toEqual(['now 11:00 fill', '10:00 cancelled', '11:00 blocked', '12:00 next!']);
});

test('the end of the day says so', () => {
  expect(plan('18:30', appt('17:00', { status: 'COMPLETED' }))).toEqual(['17:00 done', 'now rest']);
  expect(plan('17:10', appt('16:00', { status: 'COMPLETED' }))).toEqual(['16:00 done', 'now rest']);
  expect(plan('15:10', appt('14:00', { status: 'COMPLETED' }))).toEqual(['14:00 done', 'now rest fill']); // nearly 3 hours left to sell
  expect(plan('10:00')).toEqual([]);
});

test('waiting times read naturally', () => {
  expect([1, 40, 60, 61, 130].map(inWords)).toEqual(['1 minute', '40 minutes', '1 hour', '1 hour 1 min', '2 hours 10 min']);
});

test('completing one visit of a repeating appointment leaves the others alone', () => {
  const weekly = appt('10:00', { recurrence: { frequency: 'WEEKLY', interval: 1 } });
  const r = settleVisit(weekly, 'COMPLETED' as any);
  expect(r.isNew).toBe(true);
  expect(r.appt).toMatchObject({ status: 'COMPLETED', date: '2027-01-05' });
  expect(r.appt.recurrence).toBeUndefined();
  expect(r.appt.id).toMatch(/_completed$/);
  expect(settleVisit(appt('10:00'), 'CANCELLED' as any)).toEqual({ isNew: false, appt: appt('10:00', { status: 'CANCELLED' }) });
});

test('coming up includes later repeats, in order, without cancelled ones', () => {
  const weekly = appt('14:00', { id: 'w', date: '2026-12-30', recurrence: { frequency: 'WEEKLY', interval: 1 } });
  const list = [appt('10:00', { id: 'b', date: '2027-01-07' }), weekly, appt('09:00', { id: 'a', date: '2027-01-06' }), appt('08:00', { id: 'x', date: '2027-01-06', status: 'CANCELLED' })];
  expect(upcomingVisits(list, '2027-01-05', 4).map((a) => `${a.date} ${a.time}`)).toEqual(['2027-01-06 09:00', '2027-01-06 14:00', '2027-01-07 10:00', '2027-01-13 14:00']);
});

test('money reads like a price tag', () => {
  expect([0, 75, 1250, 42.5].map(formatMoney)).toEqual(['$0', '$75', '$1,250', '$42.50']);
});
