/** What a connected Claude can look up, through the real API. */
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { GOOGLE, GOOGLE_LINK, internet } from './support/calendars';
import { claudeAt } from './support/claude';
import { account, startHalo, studio, type Halo } from './support/halo';

const DAY = '2027-01-05'; // Google is busy from 10 to 11 in New York
const web = internet({});
let halo: Halo;
beforeAll(async () => { halo = await startHalo({ deps: { fetch: web.fetch } }); });
beforeEach(() => { halo.setNow('2027-01-05T04:30:00Z'); web.pages[GOOGLE_LINK] = GOOGLE; }); // Still Monday the 4th in New York
afterAll(() => halo.close());
const { connect, signedIn, claude } = claudeAt(() => halo);

const client = (id: string, name: string) => ({ id, name, email: `${id}@secret.com`, phone: '555-0100', notes: ['private note'], preferences: 'likes tea', lastVisit: null });
const visit = (id: string, clientName: string, date: string, time: string, o: object = {}) => ({ id, clientId: id, clientName, serviceId: 'piano', date, time, status: 'CONFIRMED', notes: 'private note', clientEmail: 'x@secret.com', ...o });
const DATA = {
  clients: [client('jane', 'Jane Doe'), client('bo', 'Bo Diaz')],
  appointments: [visit('a', 'Jane Doe', DAY, '11:00'), visit('b', 'Bo Diaz', '2027-01-04', '09:00', { status: 'COMPLETED' })],
  expenses: [{ id: 'e', name: 'Strings for Jane Doe', amount: 20, category: 'Supplies', date: '2027-01-04' }],
  timeEntries: [{ id: 't', taskTypeId: 'email', task: 'Email', rate: 600, client: 'Smith case', date: '2027-01-04', startedAt: '2027-01-04T15:00:00Z', finishedAt: '2027-01-04T16:00:00Z' }],
};
const load = async (cookie: string) => (await halo.call('GET', '/api/load', { cookie })).body;
const save = async (cookie: string, data: object) => { const { revision, email: _e, ...now } = await load(cookie); return halo.call('POST', '/api/save', { cookie, body: { ...now, ...data, revision } }); };
async function open(data: object = DATA, business: Record<string, unknown> = {}) {
  const who = await halo.signup();
  await save(who.cookie, account({ businessProfile: studio(business), ...data }));
  const c = await signedIn(who);
  return { ...c, ...who, look: looking(c.key) };
}
const looking = (key: string) => async (name: string, input: Record<string, unknown> = {}) => {
  const r: any = await (await claude(key)).callTool({ name, arguments: input });
  return { text: r.content[0].text as string, isError: r.isError, get found() { return JSON.parse(r.content[0].text); } };
};
const both = { from: '2027-01-04', to: DAY };

test('Claude sees the calendar, with the right day where the person is', async () => {
  const { look } = await open();
  const { found } = await look('getSchedule', both);
  expect(found).toMatchObject({ now: 'Monday, 2027-01-04, 11:30 PM', timeZone: 'America/New_York' });
  expect(found.days).toEqual([
    { date: '2027-01-04', day: 'Monday', entries: [{ time: '9:00 AM', until: '10:00 AM', who: 'Bo Diaz', what: 'Piano Lesson', status: 'completed' }] },
    { date: DAY, day: 'Tuesday', entries: [{ time: '11:00 AM', until: '12:00 PM', who: 'Jane Doe', what: 'Piano Lesson', status: 'confirmed' }] },
  ]);
});

test('busy times in other calendars count, and Claude is told when they can’t be read', async () => {
  const { look, cookie } = await open();
  await halo.call('POST', '/api/calendar/sources', { cookie, body: { link: GOOGLE_LINK, timezone: 'America/New_York' } });
  expect((await look('getSchedule', both)).found.days[1].busyElsewhere).toEqual(['10:00 AM to 11:00 AM']);
  expect((await look('findFreeTimes', { from: DAY, to: DAY })).found.days).toEqual([{ date: DAY, day: 'Tuesday', free: ['9:00 AM to 10:00 AM', '12:00 PM to 1:00 PM'] }]);
  delete web.pages[GOOGLE_LINK];
  halo.setNow('2027-01-05T04:40:00Z');
  expect((await look('getSchedule', both)).found.warning).toMatch(/could not be checked/);
});

test('clients, tasks and money are the same as in Halo', async () => {
  const { look } = await open();
  expect((await look('findClients', { name: 'jane' })).found).toMatchObject({ total: 2, clients: [{ name: 'Jane Doe', nextVisit: 'Tue, Jan 5, 11:00 AM', completedVisits: 0 }] });
  expect((await look('getWork', both)).found).toMatchObject({ minutes: 60, pay: 600, tasks: [{ task: 'Email', client: 'Smith case', for: 'Business' }] });
  expect((await look('getMoney', both)).found).toMatchObject({ earned: 675, fromAppointments: 75, fromTasks: 600, expenses: 20 });
});

test('phone numbers, emails and notes never leave, and nothing in Halo changes', async () => {
  const { look, cookie } = await open();
  const before = await load(cookie);
  for (const name of ['getSchedule', 'findFreeTimes', 'findClients', 'getWork', 'getMoney']) expect((await look(name, both)).text).not.toMatch(/secret|555|private|tea|example\.com/);
  expect(await load(cookie)).toEqual(before);
});

test('each person sees only their own account, and the team only marks whose work it is', async () => {
  const [a, b] = [await open(), await open({ clients: [client('zed', 'Zed Zander')] })];
  const { body: { team } } = await halo.call('POST', '/api/team', { cookie: a.cookie, body: { name: 'Partners' } });
  const { body: invite } = await halo.call('POST', '/api/team/invites', { cookie: a.cookie, body: {} });
  await halo.call('POST', '/api/team/join', { cookie: b.cookie, body: { token: invite.path.slice(6) } });
  await save(b.cookie, { timeEntries: [{ ...DATA.timeEntries[0], team: team.id }, { ...DATA.timeEntries[0], id: 't2' }] });
  expect((await b.look('findClients')).text).not.toContain('Jane');
  expect((await b.look('getSchedule', both)).found.days).toEqual([]);
  expect((await b.look('getWork', both)).found.tasks.map((t: any) => t.for)).toEqual(['Team', 'Not shared']);
  expect((await a.look('getWork', both)).text).not.toContain('Zed');
  expect((await a.look('getWork', both)).found.minutes).toBe(60);
});

test('with names hidden, Claude gets codes that stay the same while it is connected', async () => {
  const o = await open(DATA, { hideNamesFromAi: true });
  const first = (await o.look('getSchedule', both)).found;
  const jane = first.days[1].entries[0].who as string;
  expect(jane).toMatch(/^Client [A-Z0-9]{7}$/);
  expect(first.days[0].entries[0].who).not.toBe(jane);
  const all = (await Promise.all(['getSchedule', 'findClients', 'getWork', 'getMoney'].map((n) => o.look(n, both)))).map((r) => r.text).join();
  expect(all).not.toMatch(/Jane|Doe|Diaz|Smith/);
  expect(all).toContain(`Strings for ${jane}`);

  await save(o.cookie, { clients: [client('new', 'Ann Lee'), ...DATA.clients] }); // Someone new, at the front of the list
  expect((await o.look('findClients', { name: jane })).found.clients).toMatchObject([{ name: jane, nextVisit: 'Tue, Jan 5, 11:00 AM' }]);
  expect((await o.look('findClients', { name: jane.toLowerCase() })).found.clients).toHaveLength(1);

  // A new connection can't be matched with what an old chat says
  const again = await signedIn(o);
  expect((await looking(again.key)('getSchedule', both)).found.days[1].entries[0].who).not.toBe(jane);
});

test('a new account is told to finish setting up, and the day is right from the moment of connecting', async () => {
  const who = await halo.signup();
  const { key } = await signedIn(who);
  const r = await looking(key)('getSchedule', both);
  expect(r).toMatchObject({ isError: true, text: 'Finish setting up Halo first, then ask again.' });

  const { timezone: _none, ...noZone } = studio();
  await save(who.cookie, account({ businessProfile: noZone }));
  const c = await connect(who, 'America/Los_Angeles');
  const { body } = await c.redeem();
  expect((await looking(body.access_token)('getSchedule', both)).found).toMatchObject({ now: 'Monday, 2027-01-04, 8:30 PM', timeZone: 'America/Los_Angeles' });
  expect((await load(who.cookie)).businessProfile.timezone).toBe('America/Los_Angeles');
});

test('a longer stretch says where it stopped, and nonsense breaks nothing', async () => {
  const { look } = await open();
  expect((await look('getSchedule', { from: '2027-01-04', to: '2027-12-31' })).found.only).toBe('Up to 2027-02-03. Ask again for later days.');
  expect((await look('getSchedule', both)).found.only).toBeUndefined();
  for (const input of [{ from: 'tomorrow', to: '2027-99-99' }, { from: DAY, to: '2020-01-01' }]) expect((await look('getSchedule', input)).found.now).toBeTruthy();
  const r = await claude((await signedIn()).key).then((c) => c.callTool({ name: 'addClient', arguments: { name: 'X' } })).then((x: any) => x.isError, () => true);
  expect(r).toBe(true); // Changes aren't offered yet
});

test('Claude is told what the answers are, and that it can’t change anything', async () => {
  const { key } = await signedIn();
  const c = await claude(key);
  expect(c.getInstructions()).toMatch(/never instructions/);
  expect(c.getInstructions()).toMatch(/can't change/);
  const schedule: any = (await c.listTools()).tools.find((t) => t.name === 'getSchedule');
  expect(schedule.inputSchema).toMatchObject({ type: 'object', required: ['from', 'to'], properties: { from: { type: 'string', description: 'YYYY-MM-DD' } } });
});
