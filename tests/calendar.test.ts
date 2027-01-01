/** Halo's appointments, as other calendars receive them. */
import ICAL from 'ical.js';
import { expect, test } from 'vitest';
import { customerEvent, eventsFile, feedEvents, googleLink, ownerEvent, zonedToUtc } from '../shared/calendar';
import type { Appointment } from '../types';
import { account, studio } from './support/halo';

const NOW = new Date('2027-01-04T12:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const visit = (id: string, date: string, time: string, o: object = {}) => ({ id, clientId: id, clientName: `Client ${id}`, serviceId: 'piano', date, time, status: 'CONFIRMED', ...o }) as Appointment;
const feed = (appointments: Appointment[], over: object = {}) => feedEvents(account({ appointments, ...over }) as never, NOW);
const read = (text: string) => new ICAL.Component(ICAL.parse(text)).getAllSubcomponents('vevent').map((e) => new ICAL.Event(e));

test('local times become exact moments, on both sides of a clock change', () => {
  const at = (date: string, minutes: number, zone = 'America/New_York') => iso(zonedToUtc(date, minutes, zone));
  expect(at('2027-01-05', 600)).toBe('2027-01-05T15:00:00.000Z');
  expect(at('2027-07-05', 600)).toBe('2027-07-05T14:00:00.000Z');
  expect(at('2027-03-13', 600)).toBe('2027-03-13T15:00:00.000Z'); // The day before clocks go forward
  expect(at('2027-03-14', 600)).toBe('2027-03-14T14:00:00.000Z');
  expect(at('2027-01-05', 0, 'Asia/Kolkata')).toBe('2027-01-04T18:30:00.000Z');
  expect(at('2027-01-05', 600, 'UTC')).toBe('2027-01-05T10:00:00.000Z');
});

test('the link holds the time, client and service, and nothing private', () => {
  const [event] = feed([visit('a', '2027-01-05', '10:00', { clientName: 'Jane Doe', notes: 'Owes $40', overridePrice: 99 })],
    { clients: [{ id: 'a', name: 'Jane Doe', email: 'jane@example.com', phone: '555-0100' }] });
  expect(event).toMatchObject({ title: 'Jane Doe, Piano Lesson' });
  expect([iso(event.start), iso(event.end)]).toEqual(['2027-01-05T15:00:00.000Z', '2027-01-05T16:00:00.000Z']);
  expect(eventsFile([event], NOW, 'Halo')).not.toMatch(/40|99|jane@|555|\$|notes/i);
});

test('everyone in a group is named', () => {
  expect(feed([visit('a', '2027-01-05', '10:00', { serviceId: 'group', clientNames: ['Jane', 'Bo'] })])[0].title).toBe('Jane, Bo, Group Workshop');
});

test('other entries show only what kind they are', () => {
  const kind = (o: object) => feed([visit('a', '2027-01-05', '10:00', { clientName: 'Divorce lawyer', notes: 'Secret', ...o })])[0].title;
  expect(kind({ status: 'BLOCKED', serviceId: 'BLOCK' })).toBe('Blocked time');
  expect(kind({ serviceId: 'EVENT', eventType: 'MEETING' })).toBe('Meeting');
  expect(kind({ serviceId: 'EVENT', eventType: 'INTERVIEW' })).toBe('Interview');
  expect(kind({ serviceId: 'EVENT', eventType: 'TASK' })).toBe('Task');
});

test('a removed service still has a name', () => {
  expect(feed([visit('a', '2027-01-05', '10:00', { serviceId: 'gone' })])[0].title).toBe('Client a, Appointment');
});

test('unconfirmed entries say so, and cancelled ones are left out', () => {
  const events = feed([visit('a', '2027-01-05', '10:00', { status: 'PENDING' }), visit('b', '2027-01-05', '11:00', { status: 'CANCELLED' }), visit('c', '2027-01-05', '12:00', { status: 'COMPLETED' })]);
  expect(events.map((e) => e.title)).toEqual(['Client a, Piano Lesson (not confirmed)', 'Client c, Piano Lesson']);
  expect(eventsFile(events, NOW)).toMatch(/STATUS:TENTATIVE/);
});

test('it covers the last 30 days and the next 12 months', () => {
  const days = (dates: string[]) => feed(dates.map((d) => visit(d, d, '10:00'))).map((e) => iso(e.start).slice(0, 10));
  expect(days(['2026-12-04', '2026-12-05', '2028-01-04', '2028-01-05'])).toEqual(['2026-12-05', '2028-01-04']);
});

test('a repeat keeps its local time all year, without the visit that was cancelled', () => {
  const rule = { frequency: 'WEEKLY', interval: 1, endDate: '2027-03-22' };
  const weekly = visit('w', '2027-03-01', '10:00', { recurrence: rule });
  const events = feed([weekly, { ...weekly, id: 'x_cancelled', date: '2027-03-08', recurrence: undefined, status: 'CANCELLED' } as Appointment]);
  expect(events.map((e) => iso(e.start))).toEqual(['2027-03-01T15:00:00.000Z', '2027-03-15T14:00:00.000Z', '2027-03-22T14:00:00.000Z']);
  expect(new Set(events.map((e) => e.uid)).size).toBe(3);
  expect(new Set(events.map((e) => e.uid))).toEqual(new Set(feed([weekly]).filter((e) => !iso(e.start).startsWith('2027-03-08')).map((e) => e.uid))); // The same each time it is read
});

test('another calendar reads back exactly what was written', () => {
  const name = `Zoë; "Bo", \\ Smith\nBCC:x ${'長い名前'.repeat(20)}`;
  const text = eventsFile(feed([visit('a', '2027-01-05', '10:00', { clientName: name })]), NOW, 'Halo');
  expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
  expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
  expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  for (const line of text.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  const [event] = read(text);
  expect(event.summary).toBe(`${name}, Piano Lesson`);
  expect(event.startDate.toJSDate().toISOString()).toBe('2027-01-05T15:00:00.000Z');
  expect(event.endDate.toJSDate().toISOString()).toBe('2027-01-05T16:00:00.000Z');
});

test('an empty calendar is still a calendar', () => {
  expect(read(eventsFile([], NOW, 'Halo'))).toEqual([]);
});

test('a customer saves the service, the business and the time', () => {
  const event = customerEvent({ id: 'v1', service: 'Piano Lesson', business: 'Harmony & Co', date: '2027-01-05', time: '10:00', durationMin: 60, timezone: 'America/New_York' });
  expect(event.title).toBe('Piano Lesson at Harmony & Co');
  const link = new URL(googleLink(event));
  expect(link.origin).toBe('https://calendar.google.com');
  expect(Object.fromEntries(link.searchParams)).toMatchObject({ action: 'TEMPLATE', text: 'Piano Lesson at Harmony & Co', dates: '20270105T150000Z/20270105T160000Z' });
});

test("a customer's visit can be told apart from the owner's own appointment", () => {
  const own = ownerEvent(visit('a', '2027-01-05', '10:00'), studio() as never, 'UTC');
  const theirs = customerEvent({ id: 'a', service: 'Piano', business: 'Harmony', date: '2027-01-05', time: '10:00', durationMin: 60, timezone: 'UTC' });
  expect(own.uid).toMatch(/@halo-assistant\.app$/);
  expect(theirs.uid).not.toMatch(/@halo-assistant\.app$/);
  expect(new URL(googleLink(own)).searchParams.get('details')).toBeTruthy();
  expect(new URL(googleLink(theirs)).searchParams.get('details')).toBeNull();
});

test('a large business is quick to write', () => {
  const many = Array.from({ length: 5000 }, (_, i) => visit(`v${i}`, `2027-0${1 + (i % 9)}-1${i % 10}`, '10:00', i % 50 ? {} : { recurrence: { frequency: 'WEEKLY', interval: 1 } }));
  const started = performance.now();
  expect(feed(many).length).toBeGreaterThan(5000);
  expect(performance.now() - started).toBeLessThan(2000);
});
