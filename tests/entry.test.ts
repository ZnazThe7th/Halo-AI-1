import { expect, test } from 'vitest';
import { applyEntry, entryOf, newEntry } from '../services/entry';
import { studio } from './support/halo';

const services = studio().services as any;
const online = { id: 'o', clientId: 'jane', clientName: 'Jane Doe', clientIds: ['jane'], clientNames: ['Jane Doe'], serviceId: 'piano', date: '2027-01-05', time: '10:00', status: 'CONFIRMED', source: 'ONLINE' } as any;
const ok = (r: ReturnType<typeof applyEntry>) => { if ('error' in r) throw new Error(r.error); return r.appt; };

test('an online booking can be renamed and stays linked to its client', () => {
  expect(ok(applyEntry({ ...online, clientName: 'Jane Smith' }, 'APPOINTMENT', services))).toMatchObject({ clientName: 'Jane Smith', clientNames: ['Jane Smith'], clientId: 'jane', clientIds: ['jane'], source: 'ONLINE' });
});

test('renaming the first person in a group keeps the others', () => {
  const group = { ...online, serviceId: 'group', clientIds: ['jane', 'bo'], clientNames: ['Jane Doe', 'Bo'], numberOfPeople: 2 };
  expect(ok(applyEntry({ ...group, clientName: 'Jo' }, 'APPOINTMENT', services))).toMatchObject({ clientNames: ['Jo', 'Bo'], clientIds: ['jane', 'bo'], numberOfPeople: 2 });
});

test('more people in a group are counted in the price', () => {
  const group = { ...newEntry('2027-01-05', services), clientName: 'Jane', serviceId: 'group', numberOfPeople: 3 };
  expect(ok(applyEntry(group, 'APPOINTMENT', services))).toMatchObject({ numberOfPeople: 3, clientNames: ['Jane', 'Client 2', 'Client 3'] });
});

test('each kind of entry is stored the way the calendar reads it', () => {
  const draft = newEntry('2027-01-05', services);
  expect(draft).toMatchObject({ date: '2027-01-05', time: '09:00', serviceId: 'piano', status: 'CONFIRMED' });
  expect(ok(applyEntry({ ...draft, clientName: 'Team' }, 'MEETING', services))).toMatchObject({ eventType: 'MEETING', serviceId: 'EVENT', clientName: 'Team' });
  expect(ok(applyEntry({ ...draft, notes: 'Order strings' }, 'TASK', services))).toMatchObject({ eventType: 'TASK', clientName: 'Order strings' });
  const block = ok(applyEntry(draft, 'BLOCK', services));
  expect(block).toMatchObject({ status: 'BLOCKED', serviceId: 'BLOCK', clientName: 'Blocked time' });
  expect(entryOf(block)).toBe('BLOCK');
  expect(entryOf(online)).toBe('APPOINTMENT');
});

test('missing details are explained', () => {
  const draft = newEntry('2027-01-05', services);
  expect(applyEntry(draft, 'APPOINTMENT', services)).toEqual({ error: "Enter the client's name." });
  expect(applyEntry(draft, 'TASK', services)).toEqual({ error: 'Describe the task.' });
  expect(applyEntry({ ...draft, clientName: 'Jo', time: '' }, 'APPOINTMENT', services)).toEqual({ error: 'Choose a date and time.' });
  expect(applyEntry({ ...newEntry('2027-01-05', []), clientName: 'Jo' }, 'APPOINTMENT', [])).toEqual({ error: 'Add a service in Settings first.' });
});
