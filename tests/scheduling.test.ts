import { expect, test } from 'vitest';
import { appointmentsOn, availableSlots, openDays, zonedNow } from '../shared/scheduling';
import { studio } from './support/halo';

const business = studio() as any; // 09:00-13:00 in New York
const piano = business.services[0]; // 60 minutes
const now = new Date('2027-01-04T12:00:00Z'); // Monday, 07:00 in New York
const appt = (o: object) => ({ id: 'a', clientId: 'c', clientName: 'Sam', serviceId: 'piano', date: '2027-01-05', time: '10:00', status: 'CONFIRMED', ...o }) as any;
const slots = (appointments: any[] = [], date = '2027-01-05', service = piano, at = now) => availableSlots({ business, appointments, service, date, now: at });

test('offers every half hour the service fits inside working hours', () => {
  expect(slots()).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00']);
  expect(slots([], '2027-01-05', business.services[1])).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30']);
});

test('hides times that overlap an appointment, a meeting or blocked time', () => {
  expect(slots([appt({})])).toEqual(['09:00', '11:00', '11:30', '12:00']);
  expect(slots([appt({ serviceId: 'EVENT', eventType: 'MEETING' })])).toEqual(['09:00', '10:30', '11:00', '11:30', '12:00']);
  expect(slots([appt({ status: 'BLOCKED' })])).toEqual(['09:00', '11:00', '11:30', '12:00']);
});

test('a cancelled appointment frees its time', () => {
  expect(slots([appt({ status: 'CANCELLED' })])).toContain('10:00');
});

test('repeating appointments take their time on every matching day', () => {
  const weekly = appt({ date: '2026-12-01', recurrence: { frequency: 'WEEKLY', interval: 1 } }); // Tuesdays
  expect(slots([weekly])).not.toContain('10:00');
  expect(slots([weekly], '2027-01-06')).toContain('10:00');
  const cancelledOnce = appt({ id: 'x_cancelled', status: 'CANCELLED' });
  expect(slots([weekly, cancelledOnce])).toContain('10:00');
  expect(slots([weekly, cancelledOnce], '2027-01-12')).not.toContain('10:00');
});

test('every-other-week and chosen weekdays are respected', () => {
  const a = appt({ date: '2027-01-05', recurrence: { frequency: 'WEEKLY', interval: 2, daysOfWeek: [2, 4] } });
  const on = (d: string) => appointmentsOn([a], d).length === 1;
  expect(['2027-01-05', '2027-01-07', '2027-01-12', '2027-01-14', '2027-01-19', '2027-01-21'].map(on)).toEqual([true, true, false, false, true, true]);
});

test('a repeating appointment ends on its end date', () => {
  const a = appt({ date: '2027-01-05', recurrence: { frequency: 'WEEKLY', interval: 1, endDate: '2027-01-12' } });
  expect(appointmentsOn([a], '2027-01-12')).toHaveLength(1);
  expect(appointmentsOn([a], '2027-01-19')).toHaveLength(0);
});

test('today is the business\'s today, wherever the customer or server is', () => {
  const late = new Date('2027-01-05T03:00:00Z'); // still 22:00 on the 4th in New York
  expect(zonedNow(late, 'America/New_York')).toEqual({ date: '2027-01-04', minutes: 22 * 60 });
  expect(slots([], '2027-01-04', piano, late)).toEqual([]);
  expect(slots([], '2027-01-05', piano, late)).toContain('09:00');
});

test('times already past today are not offered', () => {
  expect(slots([], '2027-01-04', piano, new Date('2027-01-04T15:10:00Z'))).toEqual(['10:30', '11:00', '11:30', '12:00']);
});

test('past, impossible and far-away dates have no times', () => {
  for (const d of ['2027-01-03', '2027-02-30', '2027-06-01', 'tomorrow', '']) expect(slots([], d)).toEqual([]);
});

test('open days are the ones with at least one time left', () => {
  const full = ['09:00', '10:00', '11:00', '12:00'].map((time, i) => appt({ id: `f${i}`, time }));
  const days = openDays({ business, appointments: full, service: piano, from: '2027-01-03', now });
  expect(days).toEqual(['2027-01-04', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15', '2027-01-16']);
  expect(openDays({ business, appointments: [], service: piano, from: 'nonsense', now })).toEqual([]);
});

test('a time that overlaps something busy elsewhere is not offered', () => {
  const busy = (from: string, to: string): [number, number][] => [[Date.parse(from), Date.parse(to)]];
  const query = { business, appointments: [], service: piano, now };
  const open = (b: [number, number][], date = '2027-01-05') => availableSlots({ ...query, date, busy: b });
  expect(open(busy('2027-01-05T15:00:00Z', '2027-01-05T16:00:00Z'))).toEqual(['09:00', '11:00', '11:30', '12:00']); // 10 to 11 in New York
  expect(open(busy('2027-01-05T15:10:00Z', '2027-01-05T15:10:30Z'))).toEqual(['09:00', '10:30', '11:00', '11:30', '12:00']); // Even for a moment
  expect(open(busy('2027-01-04T22:00:00Z', '2027-01-05T14:30:00Z'))).toEqual(['09:30', '10:00', '10:30', '11:00', '11:30', '12:00']); // Since last night
  const wholeDay = busy('2027-01-05T05:00:00Z', '2027-01-06T05:00:00Z');
  expect([open(wholeDay, '2027-01-04').length, open(wholeDay).length, open(wholeDay, '2027-01-06').length]).toEqual([7, 0, 7]);
  expect(openDays({ ...query, from: '2027-01-04', busy: busy('2027-01-05T05:00:00Z', '2027-01-08T05:00:00Z') }).slice(0, 3)).toEqual(['2027-01-04', '2027-01-08', '2027-01-09']);
  // Once the clocks have gone forward, 10:00 in New York is 14:00 UTC
  expect(availableSlots({ ...query, now: new Date('2027-03-10T12:00:00Z'), date: '2027-03-15', busy: busy('2027-03-15T14:00:00Z', '2027-03-15T15:00:00Z') })).toEqual(['09:00', '11:00', '11:30', '12:00']);
});
