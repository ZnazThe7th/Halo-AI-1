/** Calendar links through the real API, with the other companies' calendars served by a stand-in. */
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { OWN_NOTE } from '../shared/calendar';
import { APPLE, APPLE_LINK, calendar, event, GOOGLE, GOOGLE_LINK, internet, OUTLOOK, OUTLOOK_LINK } from './support/calendars';
import { account, startHalo, studio, type Halo } from './support/halo';

const DAY = '2027-01-05'; // Google is busy from 10 to 11 in New York, and Outlook from 9:30 to 10:30
const web = internet({});
const logged: string[] = [];
let halo: Halo;
beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation((...args) => { logged.push(args.map((a) => (a instanceof Error ? `${a.stack} ${a.cause ?? ''}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); });
  halo = await startHalo({ deps: { fetch: web.fetch } });
});
beforeEach(() => {
  halo.setNow('2027-01-04T12:00:00Z');
  for (const k of Object.keys(web.pages)) delete web.pages[k];
  Object.assign(web.pages, { [GOOGLE_LINK]: GOOGLE, [OUTLOOK_LINK]: OUTLOOK, [APPLE_LINK.replace('webcal', 'https')]: APPLE });
  web.asked.length = 0;
});
afterAll(() => halo.close());

const visit = (id: string, date: string, time: string, o: object = {}) => ({ id, clientId: id, clientName: `Client ${id}`, serviceId: 'piano', date, time, status: 'CONFIRMED', ...o });
const load = async (cookie: string) => (await halo.call('GET', '/api/load', { cookie })).body;
async function open(over: object = {}, business: Record<string, unknown> = {}) {
  const owner = await halo.signup();
  const save = async (data: object) => { const { revision, email: _email, ...now } = await load(owner.cookie); return halo.call('POST', '/api/save', { cookie: owner.cookie, body: { ...now, ...data, revision } }); };
  await save(account({ businessProfile: studio(business), ...over }));
  const { body } = await halo.call('POST', '/api/booking-link', { cookie: owner.cookie, body: { timezone: 'America/New_York' } });
  const my = (method: string, path = '', body?: unknown) => halo.call(method, `/api/calendar${path}`, { cookie: owner.cookie, body });
  const add = (link: unknown) => my('POST', '/sources', { link, timezone: 'America/New_York' });
  const slots = async (date = DAY) => (await halo.call('GET', `/api/public/book/${body.slug}/slots?serviceId=piano&date=${date}`)).body.slots as string[];
  const book = (time: string, date = DAY) => halo.call('POST', `/api/public/book/${body.slug}`, { body: { serviceId: 'piano', date, time, people: [{ name: 'Jane Doe', email: 'jane@example.com' }] } });
  return { ...owner, slug: body.slug as string, my, add, slots, book, save };
}
const FREE = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00'];
const AROUND_GOOGLE = ['09:00', '11:00', '11:30', '12:00'];

// ---- Halo in another calendar ----

test('the private link shows the appointments to anyone who has it, until it is replaced or turned off', async () => {
  const o = await open({ appointments: [visit('a', DAY, '10:00', { clientName: 'Jane Doe', notes: 'Owes $40' })] });
  expect((await o.my('GET')).body.link).toBeNull();
  const { link } = (await o.my('POST', '/link', {})).body;
  expect(link).toMatch(/^\/api\/calendar\/feed\/[\w-]{43}\.ics$/);
  expect((await o.my('POST', '/link', {})).body.link).toBe(link); // The same on every device
  expect((await o.my('GET')).body.link).toBe(link);

  const res = await fetch(halo.url + link);
  expect(res.headers.get('content-type')).toMatch(/^text\/calendar/);
  const file = await res.text();
  expect(file).toMatch(/SUMMARY:Jane Doe\\, Piano Lesson/);
  expect(file).toMatch(/DTSTART:20270105T150000Z/);
  expect(file).not.toMatch(/Owes|example\.com|\$|75/);

  const { link: next } = (await o.my('POST', '/link', { replace: true })).body;
  expect(next).not.toBe(link);
  expect((await fetch(halo.url + link)).status).toBe(404);
  expect((await fetch(halo.url + next)).status).toBe(200);
  await o.my('DELETE', '/link');
  expect((await fetch(halo.url + next)).status).toBe(404);
  expect((await o.my('GET')).body.link).toBeNull();
});

test("without a booking link, the device's time zone is used", async () => {
  const owner = await halo.signup();
  const { revision } = await load(owner.cookie);
  await halo.call('POST', '/api/save', { cookie: owner.cookie, body: { revision, ...account({ businessProfile: studio({ timezone: undefined }), appointments: [visit('a', DAY, '10:00')] }) } });
  const { body } = await halo.call('POST', '/api/calendar/link', { cookie: owner.cookie, body: { timezone: 'Asia/Tokyo' } });
  expect(await (await fetch(halo.url + body.link)).text()).toMatch(/DTSTART:20270105T010000Z/);
});

test('the links belong to the person who is signed in', async () => {
  const a = await open();
  const b = await open();
  const id = (await a.add(GOOGLE_LINK)).body.sources[0].id;
  for (const [method, path] of [['GET', ''], ['POST', '/link'], ['DELETE', '/link'], ['POST', '/sources'], ['POST', `/sources/${id}/check`], ['DELETE', `/sources/${id}`], ['GET', `/visits/a/${DAY}`]]) {
    expect((await halo.call(method, `/api/calendar${path}`, { body: method === 'GET' ? undefined : {} })).status, `${method} ${path}`).toBe(401);
  }
  expect((await b.my('POST', `/sources/${id}/check`, {})).status).toBe(404);
  await b.my('DELETE', `/sources/${id}`);
  expect((await a.my('GET')).body.sources).toHaveLength(1);
  expect((await b.my('GET')).body.sources).toEqual([]);
  for (const bad of ['x', `${id}x`]) expect((await a.my('POST', `/sources/${bad}/check`, {})).status).toBe(404);
});

test('nobody but the server can open the tables', async () => {
  const o = await open();
  await o.add(GOOGLE_LINK);
  await o.my('POST', '/link', {});
  for (const table of ['calendar_feeds', 'calendar_sources']) {
    const mine = await fetch(`${halo.db.url}/rest/v1/${table}?select=user_email&user_email=eq.${o.email}`, { headers: { apikey: halo.db.serviceKey, authorization: 'Bearer service' } });
    expect(await mine.json()).toHaveLength(1);
    const r = await fetch(`${halo.db.url}/rest/v1/${table}?select=*`, { headers: { apikey: halo.db.anonKey, authorization: `Bearer ${halo.db.anonKey}` } });
    expect(r.ok && (await r.json()).length > 0).toBe(false);
  }
});

// ---- Busy times ----

test('busy times from another calendar are not offered or accepted', async () => {
  const o = await open();
  expect(await o.slots()).toEqual(FREE);
  const { status, body } = await o.add(` ${GOOGLE_LINK} `);
  expect(status).toBe(201);
  expect(body.sources).toEqual([{ id: expect.any(String), company: 'Google', readAt: '2027-01-04T12:00:00.000Z', failing: false, overdue: false, count: 3, next: [
    [Date.parse('2027-01-05T15:00Z'), Date.parse('2027-01-05T16:00Z')], [Date.parse('2027-01-07T05:00Z'), Date.parse('2027-01-08T05:00Z')], [Date.parse('2027-01-08T17:00Z'), Date.parse('2027-01-08T18:00Z')]] }]);
  expect(await o.slots()).toEqual(AROUND_GOOGLE);
  expect((await halo.call('GET', `/api/public/book/${o.slug}/days?serviceId=piano&from=2027-01-04`)).body.days).not.toContain('2027-01-07');
  const refused = await o.book('10:00');
  expect([refused.status, refused.body.error]).toEqual([409, 'That time was just taken or is no longer available. Please pick another.']); // The same words as a time another customer took
  expect((await o.book('11:00')).status).toBe(201);

  await o.add(OUTLOOK_LINK);
  expect(await o.slots()).toEqual(['12:00']);
  const [google] = (await o.my('GET')).body.sources;
  expect((await o.my('DELETE', `/sources/${google.id}`)).body.sources).toHaveLength(1);
  expect(await o.slots()).toEqual(['12:00']);
});

test('customers, the database, the log and the owner’s browser never get more than times', async () => {
  const o = await open();
  const added = await o.add(GOOGLE_LINK);
  expect(added.status).toBe(201);
  const seen = [JSON.stringify(added.body), JSON.stringify((await o.my('GET')).body), JSON.stringify(await load(o.cookie))];
  for (const path of ['', `/slots?serviceId=piano&date=${DAY}`, '/days?serviceId=piano&from=2027-01-04']) seen.push(JSON.stringify((await halo.call('GET', `/api/public/book/${o.slug}${path}`)).body));
  seen.push(JSON.stringify((await o.book('10:00')).body));
  web.pages[GOOGLE_LINK] = () => { throw new Error(`could not fetch ${GOOGLE_LINK}`); };
  halo.setNow('2027-01-04T13:00:00Z');
  await o.slots();
  expect(seen.join()).not.toMatch(/Dentist|Secret|Root|Hidden|0123456789abcdef|calendar\.google/);
  const rows = await (await fetch(`${halo.db.url}/rest/v1/calendar_sources?select=busy,company`, { headers: { apikey: halo.db.serviceKey, authorization: 'Bearer service' } })).text();
  expect(rows).not.toMatch(/Dentist|Secret|Root|Hidden/);
  expect(logged.join()).toMatch(/Reading a calendar at Google failed/);
  expect(logged.join()).not.toMatch(/Dentist|Root|Hidden|0123456789abcdef/);
});

test('the calendar is read again when a customer looks, and once more before a booking', async () => {
  const o = await open();
  await o.add(GOOGLE_LINK);
  const asked = () => web.asked.length;
  expect(asked()).toBe(1);
  halo.setNow('2027-01-04T12:04:00Z');
  await o.slots();
  expect(asked()).toBe(1);
  halo.setNow('2027-01-04T12:06:00Z');
  await Promise.all([o.slots(), o.slots(), o.slots(), o.slots()]);
  expect(asked()).toBe(2); // Many customers at once are still one visit to Google

  web.pages[GOOGLE_LINK] = calendar(event('UID:new', 'DTSTART:20270105T160000Z', 'DTEND:20270105T170000Z')); // Moved to 11:00
  halo.setNow('2027-01-04T12:08:00Z');
  expect((await o.book('11:00')).status).toBe(409);
  expect(asked()).toBe(3);
  expect((await o.book('10:00')).status).toBe(201);
  expect(asked()).toBe(3); // Read less than a minute ago
});

test("a calendar that can't be read keeps its last times and never closes the booking page", async () => {
  const o = await open();
  await o.add(GOOGLE_LINK);
  for (const broken of [() => new Response('Gone', { status: 404 }), () => { throw new Error('offline'); }, '<html>Please sign in</html>']) {
    web.pages[GOOGLE_LINK] = broken;
    halo.setNow(new Date(Date.parse('2027-01-04T12:00:00Z') + web.asked.length * 600_000).toISOString());
    expect(await o.slots()).toEqual(AROUND_GOOGLE);
  }
  expect((await o.my('GET')).body.sources[0]).toMatchObject({ failing: true, overdue: false, readAt: '2027-01-04T12:00:00.000Z' });
  expect((await o.book('09:00')).status).toBe(201);
  halo.setNow('2027-01-05T12:30:00Z');
  expect((await o.my('GET')).body.sources[0]).toMatchObject({ failing: true, overdue: true });

  web.pages[GOOGLE_LINK] = GOOGLE;
  const { body } = await o.my('POST', `/sources/${(await o.my('GET')).body.sources[0].id}/check`, {});
  expect(body.sources[0]).toMatchObject({ failing: false, overdue: false, readAt: '2027-01-05T12:30:00.000Z' });
});

test('a silent calendar holds a customer up for a few seconds at most', async () => {
  const o = await open();
  await o.add(GOOGLE_LINK);
  await o.add(OUTLOOK_LINK);
  web.pages[GOOGLE_LINK] = web.pages[OUTLOOK_LINK] = () => new Promise(() => {});
  halo.setNow('2027-01-04T13:00:00Z');
  const started = performance.now();
  expect(await o.slots()).toEqual(['11:00', '11:30', '12:00']);
  expect(performance.now() - started).toBeLessThan(5500);
  const again = performance.now();
  await o.slots();
  expect(performance.now() - again).toBeLessThan(1000); // The next customer doesn't wait again
}, 15_000);

test('a link is read before it is accepted', async () => {
  const o = await open();
  const refused = async (link: unknown) => { const { status, body } = await o.add(link); expect(status).toBe(400); return body.error as string; };
  expect(await refused('https://example.com/calendar.ics')).toMatch(/Google, Apple or Outlook/);
  expect(await refused(undefined)).toMatch(/Paste/);
  expect(web.asked).toEqual([]);
  expect(await refused(`${GOOGLE_LINK}.ics`)).toMatch(/couldn't read/i);
  web.pages[GOOGLE_LINK] = '<html>Sign in</html>';
  expect(await refused(GOOGLE_LINK)).toMatch(/couldn't read/i);
  expect((await o.my('GET')).body.sources).toEqual([]);
});

test('up to three different calendars', async () => {
  const o = await open();
  const more = [GOOGLE_LINK, OUTLOOK_LINK, APPLE_LINK, GOOGLE_LINK.replace('0123', '9999')];
  web.pages[more[3]] = GOOGLE;
  expect((await o.add(more[0])).status).toBe(201);
  expect((await o.add(more[0])).body.error).toMatch(/already/);
  expect((await o.add(more[1])).status).toBe(201);
  const results = await Promise.all([o.add(more[2]), o.add(more[3])]);
  expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  expect((await o.my('GET')).body.sources).toHaveLength(3);
  expect((await o.add(results[0].status === 201 ? more[3] : more[2])).body.error).toMatch(/three/);
});

test("moving an appointment frees its old time, even while a copy of it is still in the other calendar", async () => {
  const o = await open({ appointments: [visit('a', DAY, '10:00')] });
  const { link } = (await o.my('POST', '/link', {})).body;
  web.pages[GOOGLE_LINK] = await (await fetch(halo.url + link)).text(); // Google holds Halo's events
  web.pages[OUTLOOK_LINK] = calendar(event('UID:made-by-outlook', 'DTSTART:20270105T150000Z', 'DTEND:20270105T160000Z', `DESCRIPTION:${OWN_NOTE}`));
  await o.add(GOOGLE_LINK);
  await o.add(OUTLOOK_LINK);
  await o.save({ appointments: [visit('a', DAY, '12:00')] });
  expect(await o.slots()).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00']);
});

test('going back to an older copy leaves the links alone', async () => {
  const o = await open();
  const { link } = (await o.my('POST', '/link', {})).body;
  await o.add(GOOGLE_LINK);
  await halo.call('POST', '/api/copies', { cookie: o.cookie });
  const [copy] = (await halo.call('GET', '/api/copies', { cookie: o.cookie })).body;
  await halo.call('POST', `/api/copies/${copy.id}/restore`, { cookie: o.cookie });
  expect((await o.my('GET')).body).toMatchObject({ link, sources: [{ company: 'Google' }] });
});

// ---- One event ----

test('a customer can save the visit they booked, and nobody can look up others', async () => {
  const o = await open({ appointments: [visit('private', DAY, '09:00')] });
  const { body } = await o.book('11:00');
  expect(body).toEqual({ booked: true, id: expect.any(String) });
  const file = (id: string, slug = o.slug) => fetch(`${halo.url}/api/public/book/${slug}/visits/${id}`);
  const res = await file(body.id);
  expect(res.headers.get('content-type')).toMatch(/^text\/calendar/);
  const text = await res.text();
  expect(text).toMatch(/SUMMARY:Piano Lesson at Harmony Studio/);
  expect(text).toMatch(/DTSTART:20270105T160000Z/);
  expect(text).not.toMatch(/Jane|@example|Alex/);
  expect((await file('private')).status).toBe(404); // The owner's own entries
  expect((await file(body.id, (await open()).slug)).status).toBe(404);
  const { appointments } = await load(o.cookie);
  await o.save({ appointments: appointments.map((a: any) => ({ ...a, status: 'CANCELLED' })) });
  expect((await file(body.id)).status).toBe(404);
});

test('the owner can save one visit, or one day of a repeat', async () => {
  const o = await open({ appointments: [visit('a', DAY, '10:00'), visit('w', '2026-12-29', '12:00', { recurrence: { frequency: 'WEEKLY', interval: 1 } })] });
  const file = async (path: string) => { const r = await o.my('GET', `/visits/${path}`); return r.status === 200 ? r.body as string : r.status; };
  expect(await file(`a/${DAY}`)).toMatch(/Client a\\, Piano Lesson/);
  expect(await file(`w/${DAY}`)).toMatch(/DTSTART:20270105T170000Z/);
  expect(await file('a/2027-01-06')).toBe(404);
  expect(await file(`nope/${DAY}`)).toBe(404);
});

test('an owner sees their own busy times', async () => {
  const mine = await open();
  const other = await open();
  expect((await mine.add(OUTLOOK_LINK)).status).toBe(201);
  const r = await mine.my('GET', '/busy');
  expect(r).toMatchObject({ status: 200, body: { checked: true } });
  expect(r.body.busy).toContainEqual([Date.parse('2027-01-05T14:30:00Z'), Date.parse('2027-01-05T15:30:00Z')]);
  expect((await other.my('GET', '/busy')).body).toEqual({ checked: true, busy: [] });
  expect((await halo.call('GET', '/api/calendar/busy')).status).toBe(401);
  // When it can't be read, the last times still count, and Halo says it isn't sure
  delete web.pages[OUTLOOK_LINK];
  halo.setNow('2027-01-04T12:10:00Z');
  expect((await mine.my('GET', '/busy')).body).toEqual({ checked: false, busy: r.body.busy });
});
