/** Daily copies: the way back after a mistake. */
import { afterAll, beforeEach, expect, test } from 'vitest';
import { restoreCopy } from '../shared/copies';
import { account, startHalo, studio, type Halo } from './support/halo';

let halo: Halo;
beforeEach(async () => { halo ??= await startHalo(); halo.setNow('2027-01-05T15:00:00Z'); });
afterAll(() => halo.close());

const client = (id: string) => ({ id, name: id, email: '', phone: '', notes: [], preferences: '', lastVisit: null });
const load = async (cookie: string) => (await halo.call('GET', '/api/load', { cookie })).body;
const copies = async (cookie: string) => (await halo.call('GET', '/api/copies', { cookie })).body;
const save = async (cookie: string, over: Record<string, unknown>) => {
  const r = await halo.call('POST', '/api/save', { cookie, body: { revision: (await load(cookie)).revision, ...account(over) } });
  expect(r.status).toBe(200);
};
const names = async (cookie: string) => (await load(cookie)).clients.map((c: any) => c.id);

test('the first change of each day keeps a copy of how things were', async () => {
  const { cookie } = await halo.signup();
  await save(cookie, { clients: [client('monday')] });
  expect(await copies(cookie)).toEqual([]); // Nothing existed before
  halo.setNow('2027-01-06T15:00:00Z');
  await save(cookie, { clients: [client('monday'), client('tuesday')] });
  await save(cookie, { clients: [] });
  const list = await copies(cookie);
  expect(list).toEqual([{ id: expect.any(String), label: '1 client, 0 appointments, 0 tasks', createdAt: '2027-01-06T15:00:00.000Z' }]);
  expect((await halo.call('POST', `/api/copies/${list[0].id}/restore`, { cookie })).status).toBe(200);
  expect(await names(cookie)).toEqual(['monday']);
});

test("a day is the business's own day", async () => {
  const { cookie } = await halo.signup();
  await save(cookie, { clients: [client('a')] }); // studio() is in New York
  halo.setNow('2027-01-06T04:00:00Z'); // 11 PM on the 5th
  await save(cookie, { clients: [] });
  halo.setNow('2027-01-06T04:30:00Z');
  await save(cookie, { clients: [client('b')] });
  expect(await copies(cookie)).toHaveLength(1);
  halo.setNow('2027-01-06T05:30:00Z'); // Half past midnight on the 6th
  await save(cookie, { clients: [] });
  expect(await copies(cookie)).toHaveLength(2);
});

test('copies are kept for 7 days', async () => {
  const { cookie } = await halo.signup();
  for (let day = 5; day <= 16; day++) {
    halo.setNow(`2027-01-${String(day).padStart(2, '0')}T15:00:00Z`);
    await save(cookie, { clients: [client(`day${day}`)] });
  }
  expect((await copies(cookie)).map((c: any) => c.createdAt.slice(8, 10))).toEqual(['16', '15', '14', '13', '12', '11', '10']);
});

test('a restore can itself be undone', async () => {
  const { cookie } = await halo.signup();
  await save(cookie, { clients: [client('before')] });
  halo.setNow('2027-01-06T15:00:00Z');
  await save(cookie, { clients: [client('after')] });
  const [first] = await copies(cookie);
  halo.setNow('2027-01-06T16:00:00Z');
  await halo.call('POST', `/api/copies/${first.id}/restore`, { cookie });
  const [latest] = await copies(cookie);
  expect(latest.label).toBe('Before a restore: 1 client, 0 appointments, 0 tasks');
  await halo.call('POST', `/api/copies/${latest.id}/restore`, { cookie });
  expect(await names(cookie)).toEqual(['after']);
});

test('a copy can be made before resetting earnings', async () => {
  const { cookie } = await halo.signup();
  await save(cookie, { clients: [client('a')] });
  expect((await halo.call('POST', '/api/copies', { cookie })).status).toBe(201);
  expect((await copies(cookie))[0].label).toBe('Before an earnings reset: 1 client, 0 appointments, 0 tasks');
});

test("nobody can see or restore someone else's copies", async () => {
  const [a, b] = [await halo.signup('a'), await halo.signup('b')];
  await save(a.cookie, { clients: [client('a')] });
  await save(b.cookie, { clients: [client('b')] });
  await halo.call('POST', '/api/copies', { cookie: a.cookie });
  const [copy] = await copies(a.cookie);
  expect(await copies(b.cookie)).toEqual([]);
  expect((await halo.call('POST', `/api/copies/${copy.id}/restore`, { cookie: b.cookie })).status).toBe(404);
  expect((await halo.call('POST', '/api/copies/not-an-id/restore', { cookie: b.cookie })).status).toBe(404);
  expect((await halo.call('GET', '/api/copies')).status).toBe(401);
  expect(await names(b.cookie)).toEqual(['b']);
});

test('a restore keeps what customers did since', () => {
  const online = { id: 'new', clientId: 'jane', clientIds: ['jane'], clientName: 'Jane', serviceId: 'piano', date: '2027-01-09', time: '10:00', status: 'CONFIRMED', source: 'ONLINE' };
  const now = account({
    clients: [client('jane'), client('typed-in')], ratings: [{ id: 'r', appointmentId: 'old', clientId: 'x', date: '2027-01-06' }],
    appointments: [online, { ...online, id: 'mine', source: undefined }, { ...online, id: 'old', status: 'CANCELLED' }], businessProfile: studio({ taxRate: 99 }),
  }) as any;
  const copy = account({ clients: [client('a')], appointments: [{ ...online, id: 'old' }], timeEntries: [{ id: 't' }] }) as any;
  const r = restoreCopy(now, copy);
  expect(r.clients.map((c) => c.id)).toEqual(['a', 'jane']);
  expect(r.appointments.map((a) => `${a.id} ${a.status}`)).toEqual(['old CONFIRMED', 'new CONFIRMED']);
  expect(r.ratings.map((x) => x.id)).toEqual(['r']);
  expect(r.timeEntries).toEqual([{ id: 't' }]);
  expect(r.businessProfile!.taxRate).toBe(15);
});

test('a copy from an older version leaves newer lists as they are', () => {
  const { timeEntries: _new, ...old } = account() as any;
  expect(restoreCopy(account({ timeEntries: [{ id: 't' }] }) as any, { version: 1, ...old }).timeEntries).toEqual([{ id: 't' }]);
});
