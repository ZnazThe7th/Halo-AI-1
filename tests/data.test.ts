import { afterAll, beforeAll, expect, test } from 'vitest';
import { account, startHalo, type Halo } from './support/halo';

let halo: Halo;
beforeAll(async () => { halo = await startHalo(); });
afterAll(() => halo.close());

const load = async (cookie: string) => (await halo.call('GET', '/api/load', { cookie })).body;
const save = (cookie: string, revision: unknown, data: object) => halo.call('POST', '/api/save', { cookie, body: { revision, ...data } });
const client = (id: string) => ({ id, name: id, email: '', phone: '', notes: [], preferences: '', lastVisit: null });

test('a save from an out-of-date screen is refused and nothing is lost', async () => {
  const { cookie } = await halo.signup();
  const { revision } = await load(cookie);
  expect((await save(cookie, revision, account({ clients: [client('from-phone')] }))).status).toBe(200);
  const stale = await save(cookie, revision, account({ clients: [] }));
  expect(stale.status).toBe(409);
  expect(stale.body.current.clients.map((c: any) => c.id)).toEqual(['from-phone']);
  expect((await load(cookie)).clients).toHaveLength(1);
});

test('saving returns the revision needed for the next save', async () => {
  const { cookie } = await halo.signup();
  const { revision } = await load(cookie);
  const first = await save(cookie, revision, account());
  expect((await save(cookie, first.body.revision, account({ clients: [client('x')] }))).status).toBe(200);
});

test('checking for changes is cheap when there are none', async () => {
  const { cookie } = await halo.signup();
  const { revision } = await load(cookie);
  expect((await halo.call('GET', `/api/load?after=${revision}`, { cookie })).status).toBe(204);
  await save(cookie, revision, account());
  expect(await halo.call('GET', `/api/load?after=${revision}`, { cookie })).toMatchObject({ status: 200, body: { revision: revision + 1 } });
});

test('an old copy of the app that sends no revision cannot overwrite data', async () => {
  const { cookie } = await halo.signup();
  expect((await save(cookie, undefined, account())).status).toBe(428);
});

test('malformed data is refused', async () => {
  const { cookie } = await halo.signup();
  const { revision } = await load(cookie);
  expect((await save(cookie, revision, account({ clients: 'oops' }))).status).toBe(400);
  expect((await save(cookie, revision, account({ businessProfile: null }))).status).toBe(400);
});

test('save points still work and stay private', async () => {
  const a = await halo.signup('a');
  const b = await halo.signup('b');
  const made = await halo.call('POST', '/api/savepoints', { cookie: a.cookie, body: { label: 'Before tax', snapshot: account(), snapshotVersion: 1 } });
  expect(made.status).toBe(201);
  expect((await halo.call('GET', '/api/savepoints', { cookie: a.cookie })).body).toHaveLength(1);
  expect((await halo.call('GET', `/api/savepoints/${made.body.id}`, { cookie: a.cookie })).body.label).toBe('Before tax');
  expect((await halo.call('GET', `/api/savepoints/${made.body.id}`, { cookie: b.cookie })).status).toBe(404);
});
