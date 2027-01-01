/** A shared firm through the real API: who can join, and exactly what each person is sent. */
import { afterAll, beforeEach, expect, test } from 'vitest';
import { account, startHalo, studio, type Halo } from './support/halo';

let halo: Halo;
beforeEach(async () => { halo ??= await startHalo(); halo.setNow('2027-01-05T15:00:00Z'); halo.mail.length = 0; });
afterAll(() => halo.close());

type Who = { email: string; cookie: string };
const EMAIL = { id: 'email', name: 'Email', rate: 600 };
const call = (who: Who | null, method: string, path: string, body?: unknown) => halo.call(method, `/api${path}`, { cookie: who?.cookie, body });
const load = async (who: Who) => (await call(who, 'GET', '/load')).body;
const save = async (who: Who, over: Record<string, unknown>) => {
  const { revision, email: _e, ...now } = await load(who);
  expect((await call(who, 'POST', '/save', { revision, ...now, ...over })).status).toBe(200);
};
const person = async (ownerName: string, profile: object = {}): Promise<Who> => {
  const who = await halo.signup(ownerName.toLowerCase());
  const { revision } = await load(who);
  await call(who, 'POST', '/save', { revision, ...account({ businessProfile: studio({ ownerName, ...profile }) }) });
  return who;
};
const firmOf = async (who: Who) => (await call(who, 'GET', '/firm')).body.firm;
const month = async (who: Who, m = '2027-01') => (await call(who, 'GET', `/firm/month?month=${m}`)).body;
const start = async () => {
  const owner = await person('Olive', { taskTypes: [EMAIL] });
  expect((await call(owner, 'POST', '/firm', { name: 'Smith & Co' })).status).toBe(201);
  return owner;
};
const invite = async (owner: Who, email?: string) => (await call(owner, 'POST', '/firm/invites', { email })).body;
const tokenOf = (i: { path: string }) => i.path.replace('/join/', '');
const join = async (owner: Who, name: string) => {
  const who = await person(name);
  expect((await call(who, 'POST', '/firm/join', { token: tokenOf(await invite(owner)) })).status).toBe(200);
  return who;
};
const work = async (who: Who, id: string, minutes: number, o: object = {}) => {
  const firm = (await firmOf(who))?.id;
  const entry = { id, taskTypeId: 'email', task: 'Email', rate: 600, firm, client: `client-of-${id}`, date: '2027-01-05', startedAt: '2027-01-05T10:00:00.000Z', finishedAt: new Date(Date.parse('2027-01-05T10:00:00Z') + minutes * 60_000).toISOString(), ...o };
  await save(who, { timeEntries: [...(await load(who)).timeEntries, entry] });
};
const fee = (id: string, amount: number, firm?: string, o: object = {}) => ({ id, name: `fee-${id}`, amount, category: 'Other', date: '2027-01-05', firm, ...o });

test('someone starts a firm with their own tasks and rates', async () => {
  const owner = await person('Olive', { taskTypes: [EMAIL], roundUpTasks: true });
  expect(await firmOf(owner)).toBeNull();
  expect((await call(owner, 'POST', '/firm', { name: '  ' })).status).toBe(400);
  expect((await call(owner, 'POST', '/firm', { name: ' Smith & Co ' })).status).toBe(201);
  expect(await firmOf(owner)).toEqual({ id: expect.any(String), name: 'Smith & Co', role: 'owner', owner: 'Olive', people: 1, rates: [{ from: '2027-01-05T15:00:00.000Z', tasks: [EMAIL], roundUp: true }] });
  expect((await call(owner, 'POST', '/firm', { name: 'Another' })).status).toBe(409);
});

test('an invitation by email explains itself, works once, and runs out', async () => {
  const owner = await start();
  const sent = await invite(owner, 'sam@example.com');
  expect(sent).toMatchObject({ emailed: true, path: expect.stringMatching(/^\/join\/[\w-]{43}$/) });
  expect(halo.mail).toHaveLength(1);
  expect(halo.mail[0]).toMatchObject({ to: 'sam@example.com', subject: 'Olive invited you to Smith & Co on Halo' });
  expect(halo.mail[0].html).toContain(sent.path);
  const token = tokenOf(sent);
  expect((await call(null, 'GET', `/public/join/${token}`)).body).toEqual({ firm: 'Smith & Co', owner: 'Olive' });
  expect((await month(owner)).invites).toEqual([{ id: sent.id, email: 'sam@example.com', expiresAt: '2027-01-12T15:00:00.000Z' }]);

  expect((await call(null, 'POST', '/firm/join', { token })).status).toBe(401);
  const sam = await person('Sam');
  expect((await call(sam, 'POST', '/firm/join', { token })).status).toBe(200);
  expect(await firmOf(sam)).toMatchObject({ name: 'Smith & Co', role: 'member', owner: 'Olive', people: 2 });
  expect((await call(await person('Late'), 'POST', '/firm/join', { token })).status).toBe(404);
  expect((await call(null, 'GET', `/public/join/${token}`)).status).toBe(404);

  const old = tokenOf(await invite(owner));
  halo.setNow('2027-01-12T15:00:01Z');
  expect((await call(await person('Later'), 'POST', '/firm/join', { token: old })).status).toBe(404);
  expect((await month(owner)).invites).toEqual([]);
});

test('an invitation can be cancelled, but not by a member', async () => {
  const owner = await start();
  const sam = await join(owner, 'Sam');
  const i = await invite(owner);
  expect((await call(sam, 'DELETE', `/firm/invites/${i.id}`)).status).toBe(403);
  expect((await call(owner, 'DELETE', `/firm/invites/${i.id}`)).status).toBe(200);
  expect((await call(await person('Ann'), 'POST', '/firm/join', { token: tokenOf(i) })).status).toBe(404);
});

test('two people opening one invitation at once: one joins', async () => {
  const owner = await start();
  const token = tokenOf(await invite(owner));
  const both = [await person('Sam'), await person('Ann')];
  const replies = await Promise.all(both.map((w) => call(w, 'POST', '/firm/join', { token })));
  expect(replies.map((r) => r.status).sort()).toEqual([200, 404]);
  expect((await firmOf(owner)).people).toBe(2);
});

test('a member is never sent anything about anyone else', async () => {
  const owner = await start();
  const [sam, ann] = [await join(owner, 'Sam'), await join(owner, 'Ann')];
  await work(owner, 'o', 60); await work(sam, 's', 50); await work(ann, 'a', 10);
  const firm = (await firmOf(ann)).id;
  await save(ann, { expenses: [fee('secret', 40, firm)] });

  const everything = JSON.stringify([await firmOf(sam), await month(sam), await month(sam, '2026-12'), (await call(sam, 'GET', '/load')).body]);
  for (const other of ['Ann', 'ann-', owner.email, 'client-of-a', 'client-of-o', 'fee-secret', '"o"', '"a"']) expect(everything).not.toContain(other);
  expect(await month(sam)).toEqual({ month: '2027-01', totals: { minutes: 120, earned: 1200, spent: 40 } });
  for (const [method, path] of [['PUT', '/firm'], ['DELETE', '/firm'], ['POST', '/firm/invites'], ['DELETE', `/firm/members/${ann.email}`]]) {
    expect((await call(sam, method, path, method === 'PUT' ? { name: 'Mine' } : {})).status, `${method} ${path}`).toBe(403);
  }
  const stranger = await person('Zed');
  expect((await call(stranger, 'GET', '/firm/month?month=2027-01')).status).toBe(404);
  expect((await call(null, 'GET', '/firm/month?month=2027-01')).status).toBe(401);
});

test('members wait for totals until three people have earned something', async () => {
  const owner = await start();
  const [sam] = [await join(owner, 'Sam'), await join(owner, 'Ann')];
  await work(owner, 'o', 60); await work(sam, 's', 50);
  expect(await month(sam)).toEqual({ month: '2027-01', totals: null });
  expect((await month(owner)).totals).toEqual({ minutes: 110, earned: 1100, spent: 0 });
});

test("the owner sees each person's firm work, and nothing personal", async () => {
  const owner = await start();
  const sam = await person('Sam');
  await work(sam, 'before-joining', 60); // Not in a firm yet, so not marked
  await call(sam, 'POST', '/firm/join', { token: tokenOf(await invite(owner)) });
  await work(sam, 'firm', 50);
  await work(sam, 'private', 50, { firm: undefined, personal: true });
  const firm = (await firmOf(sam)).id;
  await save(sam, { expenses: [fee('court', 85, firm), fee('lunch', 12, undefined, { personal: true })], clients: [{ id: 'c', name: 'Hidden Client', email: '', phone: '', notes: [] }] });

  const seen = await month(owner);
  expect(seen.people.map((p: any) => [p.name, p.minutes, p.earned, p.spent])).toEqual([['Olive', 0, 0, 0], ['Sam', 50, 500, 85]]);
  expect(seen.people[1].tasks).toMatchObject([{ id: 'firm', client: 'client-of-firm', amount: 500 }]);
  for (const hidden of ['before-joining', 'private', 'lunch', 'Hidden Client']) expect(JSON.stringify(seen)).not.toContain(hidden);
});

test("the owner's rates count, whatever a member's device sends", async () => {
  const owner = await start();
  const sam = await join(owner, 'Sam');
  await work(sam, 'a', 60, { rate: 99_999 });
  await work(sam, 'b', 60, { taskTypeId: 'made-up', rate: 99_999 });
  expect((await month(owner)).totals.earned).toBe(600);

  halo.setNow('2027-01-05T16:00:00Z');
  expect((await call(owner, 'PUT', '/firm', { tasks: [{ ...EMAIL, rate: 1000 }], roundUp: false })).status).toBe(200);
  await work(sam, 'c', 60, { startedAt: '2027-01-05T17:00:00.000Z', finishedAt: '2027-01-05T18:00:00.000Z' });
  expect((await month(owner)).totals.earned).toBe(1600);
  expect((await firmOf(sam)).rates).toHaveLength(2);
  for (const tasks of ['x', [{ id: 'a', name: '', rate: 1 }], [{ id: 'a', name: 'A', rate: -1 }], [{ id: 'a', name: 'A', rate: null }], [EMAIL, EMAIL]]) {
    expect((await call(owner, 'PUT', '/firm', { tasks, roundUp: false })).status).toBe(400);
  }
  expect((await call(owner, 'PUT', '/firm', { name: 'Smith & Daughters' })).body.firm).toMatchObject({ name: 'Smith & Daughters', rates: [{}, {}] });
});

test('two devices changing the firm at once both count', async () => {
  const owner = await start();
  await Promise.all([1, 2, 3, 4].map((n) => call(owner, 'PUT', '/firm', { tasks: [{ ...EMAIL, rate: n }], roundUp: false })));
  expect((await firmOf(owner)).rates).toHaveLength(5);
});

test('leaving keeps past totals, and rejoining counts nothing twice', async () => {
  const owner = await start();
  const sam = await join(owner, 'Sam');
  await work(sam, 's', 50);
  expect((await call(sam, 'POST', '/firm/leave')).status).toBe(200);
  expect(await firmOf(sam)).toBeNull();
  expect((await call(sam, 'GET', '/firm/month?month=2027-01')).status).toBe(404);
  expect((await load(sam)).timeEntries).toHaveLength(1);

  await save(sam, { timeEntries: [] }); // Tidying up their own account
  const after = await month(owner);
  expect(after.totals).toMatchObject({ minutes: 50, earned: 500 });
  expect(after.people.find((p: any) => p.name === 'Sam')).toMatchObject({ active: false, earned: 500 });
  expect((await firmOf(owner)).people).toBe(1);

  await call(sam, 'POST', '/firm/join', { token: tokenOf(await invite(owner)) });
  await work(sam, 's', 600); await work(sam, 'new', 60);
  expect((await month(owner)).totals).toMatchObject({ minutes: 110, earned: 1100 });
});

test('the owner can remove someone, and closing the firm ends it for everyone', async () => {
  const owner = await start();
  const [sam, ann] = [await join(owner, 'Sam'), await join(owner, 'Ann')];
  await work(sam, 's', 50);
  expect((await call(owner, 'POST', '/firm/leave')).status).toBe(400);
  expect((await call(owner, 'DELETE', `/firm/members/${owner.email}`)).status).toBe(400);
  expect((await call(owner, 'DELETE', `/firm/members/${encodeURIComponent(sam.email)}`)).status).toBe(200);
  expect((await call(owner, 'DELETE', `/firm/members/${encodeURIComponent(sam.email)}`)).status).toBe(404);
  expect(await firmOf(sam)).toBeNull();
  expect((await month(owner)).totals.earned).toBe(500);

  expect((await call(owner, 'DELETE', '/firm')).status).toBe(200);
  expect([await firmOf(owner), await firmOf(ann)]).toEqual([null, null]);
  expect((await load(sam)).timeEntries).toHaveLength(1);
  expect((await call(owner, 'POST', '/firm', { name: 'Again' })).status).toBe(201);
});

test('one firm per person, and at most 25 people', async () => {
  const [a, b] = [await start(), await start()];
  const sam = await join(a, 'Sam');
  const r = await call(sam, 'POST', '/firm/join', { token: tokenOf(await invite(b)) });
  expect([r.status, r.body.error]).toEqual([409, "You're already in Smith & Co. Leave it first to join another firm."]);
  expect((await call(b, 'POST', '/firm/join', { token: tokenOf(await invite(a)) })).status).toBe(409);
  for (let i = 0; i < 23; i++) {
    const who = await halo.signup('p');
    expect((await call(who, 'POST', '/firm/join', { token: tokenOf(await invite(a)) })).status).toBe(200);
  }
  const full = await call(await halo.signup('p'), 'POST', '/firm/join', { token: tokenOf(await invite(a)) });
  expect([full.status, full.body.error]).toEqual([409, 'This firm already has 25 people.']);
}, 60_000);

test('the public key can read none of it', async () => {
  for (const table of ['firms', 'firm_members', 'firm_invites']) {
    const r = await fetch(`${halo.db.url}/rest/v1/${table}?select=*`, { headers: { apikey: halo.db.anonKey, authorization: `Bearer ${halo.db.anonKey}` } });
    expect(r.ok, table).toBe(false);
  }
});

test('without email set up, the link still works and nothing claims to be sent', async () => {
  const quiet = await startHalo({ email: false });
  try {
    const { cookie } = await quiet.signup();
    await quiet.call('POST', '/api/firm', { cookie, body: { name: 'F' } });
    expect((await quiet.call('POST', '/api/firm/invites', { cookie, body: { email: 'a@example.com' } })).body).toMatchObject({ emailed: false, path: expect.any(String) });
    expect((await quiet.call('POST', '/api/firm/invites', { cookie, body: { email: 'not-an-email' } })).status).toBe(400);
  } finally { await quiet.close(); }
});
