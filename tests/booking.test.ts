import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { account, startHalo, studio, type Halo } from './support/halo';

let halo: Halo;
beforeAll(async () => { halo = await startHalo(); });
beforeEach(() => halo.setNow('2027-01-04T12:00:00Z')); // Monday, 07:00 in New York
afterAll(() => halo.close());

const DAY = '2027-01-05';
const jane = { name: 'Jane Doe', email: 'Jane@Example.com', phone: '555-0100' };
const load = async (cookie: string) => (await halo.call('GET', '/api/load', { cookie })).body;

async function openStudio(over: object = {}) {
  const owner = await halo.signup();
  const { revision } = await load(owner.cookie);
  await halo.call('POST', '/api/save', { cookie: owner.cookie, body: { revision, ...account({ businessProfile: studio(), ...over }) } });
  const link = await halo.call('POST', '/api/booking-link', { cookie: owner.cookie });
  return { ...owner, slug: link.body.slug as string, link };
}
const book = (slug: string, body: object = {}, ip?: string) =>
  halo.call('POST', `/api/public/book/${slug}`, { ip, body: { serviceId: 'piano', date: DAY, time: '10:00', people: [jane], ...body } });
const slots = async (slug: string, q = `serviceId=piano&date=${DAY}`) => (await halo.call('GET', `/api/public/book/${slug}/slots?${q}`)).body.slots;

test('each business gets its own stable link', async () => {
  const a = await openStudio();
  const b = await openStudio();
  expect(a.link.body.path).toBe(`/book/${a.slug}`);
  expect(a.slug).toMatch(/^harmony-studio/);
  expect(b.slug).not.toBe(a.slug);
  expect((await halo.call('POST', '/api/booking-link', { cookie: a.cookie })).body.slug).toBe(a.slug);
  expect((await halo.call('POST', '/api/booking-link')).status).toBe(401);
});

test('the public page shows services and nothing private', async () => {
  const s = await openStudio({ clients: [{ id: 'x', name: 'Private Person', email: 'p@example.com' }], expenses: [{ id: 'e', name: 'Rent', amount: 999 }] });
  const { status, body } = await halo.call('GET', `/api/public/book/${s.slug}`);
  expect(status).toBe(200);
  expect(Object.keys(body).sort()).toEqual(['category', 'name', 'services', 'timezone', 'today']);
  expect(JSON.stringify(body)).not.toMatch(/Private|Alex|@|999|taxRate/);
  expect((await halo.call('GET', '/api/public/book/no-such-place')).status).toBe(404);
});

test('a booking reaches the owner and takes the time', async () => {
  const s = await openStudio();
  expect(await slots(s.slug)).toContain('10:00');
  expect((await book(s.slug)).status).toBe(201);
  const data = await load(s.cookie);
  expect(data.appointments).toHaveLength(1);
  expect(data.appointments[0]).toMatchObject({ clientName: 'Jane Doe', serviceId: 'piano', date: DAY, time: '10:00', status: 'CONFIRMED', source: 'ONLINE' });
  expect(data.clients[0]).toMatchObject({ id: data.appointments[0].clientId, email: 'jane@example.com', phone: '555-0100' });
  expect(await slots(s.slug)).toEqual(['09:00', '11:00', '11:30', '12:00']);
});

test('when many customers want one slot, exactly one gets it', async () => {
  const s = await openStudio();
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => book(s.slug, { people: [{ ...jane, email: `p${i}@example.com` }] })));
  expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);
  expect((await load(s.cookie)).appointments).toHaveLength(1);
});

test('customers booking different times at once all succeed', async () => {
  const s = await openStudio();
  const results = await Promise.all(['09:00', '10:00', '11:00', '12:00'].map((time) => book(s.slug, { time, people: [{ ...jane, email: `${time.slice(0, 2)}@example.com` }] })));
  expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
  expect((await load(s.cookie)).appointments).toHaveLength(4);
});

test('an owner\'s open screen cannot wipe out a new booking', async () => {
  const s = await openStudio();
  const open = await load(s.cookie);
  await book(s.slug);
  const { revision, ...rest } = open;
  expect((await halo.call('POST', '/api/save', { cookie: s.cookie, body: { revision, ...rest } })).status).toBe(409);
  expect((await load(s.cookie)).appointments).toHaveLength(1);
});

test('a returning customer is matched by email, and blank emails never match', async () => {
  const s = await openStudio({ clients: [{ id: 'jane', name: 'Jane', email: 'jane@example.com', notes: ['likes tea'] }, { id: 'blank', name: 'Walk-in', email: '' }] });
  await book(s.slug);
  const { clients, appointments } = await load(s.cookie);
  expect(clients).toHaveLength(2);
  expect(appointments[0].clientId).toBe('jane');
  expect(clients[0].notes).toEqual(['likes tea']);
});

test('group bookings record everyone', async () => {
  const s = await openStudio();
  const people = [jane, { name: 'Bo', email: 'bo@example.com', phone: '' }];
  expect((await book(s.slug, { serviceId: 'group', people })).status).toBe(201);
  expect((await load(s.cookie)).appointments[0]).toMatchObject({ clientNames: ['Jane Doe', 'Bo'], numberOfPeople: 2 });
  expect((await book(s.slug, { time: '12:00', people })).status).toBe(400); // piano is one-to-one
});

test('bad bookings are refused with a reason', async () => {
  const s = await openStudio();
  const cases: [object, number][] = [
    [{ serviceId: 'nope' }, 400], [{ people: [] }, 400], [{ people: [{ ...jane, name: '  ' }] }, 400],
    [{ people: [{ ...jane, email: 'not-an-email' }] }, 400], [{ people: [{ ...jane, name: 'x'.repeat(500) }] }, 400],
    [{ time: '10:07' }, 409], [{ time: '20:00' }, 409], [{ date: '2027-01-03' }, 409], [{ date: 'x' }, 409],
  ];
  for (const [body, status] of cases) {
    const r = await book(s.slug, body);
    expect({ body, status: r.status }).toEqual({ body, status });
    expect(r.body.error).toBeTruthy();
  }
  expect((await load(s.cookie)).appointments).toHaveLength(0);
});

test('one visitor cannot fill the calendar with fake bookings', async () => {
  const s = await openStudio();
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await book(s.slug, { time: '03:00' }, '198.51.100.7')).status);
  expect(statuses.at(-1)).toBe(429);
});

test('customers see which days still have times', async () => {
  const s = await openStudio();
  const days = async () => (await halo.call('GET', `/api/public/book/${s.slug}/days?serviceId=piano&from=2027-01-03`)).body.days;
  expect(await days()).toContain(DAY);
  for (const time of ['09:00', '10:00', '11:00', '12:00']) await book(s.slug, { time });
  expect(await days()).not.toContain(DAY);
  expect((await halo.call('GET', `/api/public/book/${s.slug}/days?serviceId=nope&from=2027-01-03`)).status).toBe(400);
});
