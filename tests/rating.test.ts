import { afterAll, beforeAll, expect, test } from 'vitest';
import { account, startHalo, studio, type Halo } from './support/halo';

let halo: Halo;
beforeAll(async () => { halo = await startHalo(); });
afterAll(() => halo.close());

const load = async (cookie: string) => (await halo.call('GET', '/api/load', { cookie })).body;
const appointment = (o: object = {}) => ({ id: 'visit', clientId: 'jane', clientName: 'Jane', serviceId: 'piano', date: '2026-12-30', time: '10:00', status: 'COMPLETED', ...o });
async function open(on: Halo, over: object = {}) {
  const owner = await on.signup();
  const { revision } = (await on.call('GET', '/api/load', { cookie: owner.cookie })).body;
  await on.call('POST', '/api/save', { cookie: owner.cookie, body: { revision, ...account({
    businessProfile: studio({ staff: [{ id: 's1', name: 'Alex', phone: '555-9999' }] }),
    clients: [{ id: 'jane', name: 'Jane', email: 'jane@example.com', notes: ['private note'] }],
    appointments: [appointment()], ...over,
  }) } });
  return owner;
}
const ask = (on: Halo, cookie: string, id = 'visit') => on.call('POST', `/api/appointments/${id}/rating-request`, { cookie });
const token = (r: { body: any }) => r.body.path.split('/').pop() as string;

test('completing a visit emails the customer a link that works on their own device', async () => {
  const o = await open(halo);
  const r = await ask(halo, o.cookie);
  expect(r).toMatchObject({ status: 200, body: { emailed: true } });
  const mail = halo.mail.at(-1)!;
  expect(mail.to).toBe('jane@example.com');
  expect(mail.html).toContain(r.body.path);

  const page = await halo.call('GET', `/api/public/rate/${token(r)}`);
  expect(page.body).toEqual({ business: 'Harmony Studio', service: 'Piano Lesson', date: '2026-12-30', time: '10:00', staff: [{ id: 's1', name: 'Alex' }] });

  const sent = await halo.call('POST', `/api/public/rate/${token(r)}`, { body: { businessRating: 5, staffId: 's1', staffRating: 4, comment: ' Lovely ' } });
  expect(sent.status).toBe(201);
  const data = await load(o.cookie);
  expect(data.ratings).toHaveLength(1);
  expect(data.ratings[0]).toMatchObject({ appointmentId: 'visit', clientId: 'jane', businessRating: 5, staffRating: 4, staffId: 's1', comment: 'Lovely' });
  expect(data.ratings[0].date).toBeTruthy();
  expect(data.appointments[0].rating.businessRating).toBe(5);
});

test('a link can be used once', async () => {
  const o = await open(halo);
  const t = token(await ask(halo, o.cookie));
  const both = await Promise.all([1, 5].map((businessRating) => halo.call('POST', `/api/public/rate/${t}`, { body: { businessRating } })));
  expect(both.map((r) => r.status).sort()).toEqual([201, 410]);
  expect((await load(o.cookie)).ratings).toHaveLength(1);
  expect((await halo.call('GET', `/api/public/rate/${t}`)).status).toBe(410);
});

test('a guessed or old-style link does not work', async () => {
  await open(halo);
  expect((await halo.call('GET', `/api/public/rate/${Buffer.from('visit:jane').toString('base64')}`)).status).toBe(404);
});

test('nonsense ratings are refused and the link still works afterwards', async () => {
  const o = await open(halo);
  const t = token(await ask(halo, o.cookie));
  for (const body of [{}, { businessRating: 0 }, { businessRating: 6 }, { businessRating: 4.5 }, { businessRating: 5, staffId: 'stranger', staffRating: 5 }, { businessRating: 5, comment: 'x'.repeat(5000) }]) {
    expect((await halo.call('POST', `/api/public/rate/${t}`, { body })).status).toBe(400);
  }
  expect((await halo.call('POST', `/api/public/rate/${t}`, { body: { businessRating: 5 } })).status).toBe(201);
});

test('only the owner\'s completed visits can be rated', async () => {
  const o = await open(halo, { appointments: [appointment({ status: 'CONFIRMED' })] });
  expect((await ask(halo, o.cookie)).status).toBe(400);
  expect((await ask(halo, o.cookie, 'missing')).status).toBe(404);
  const other = await open(halo, { appointments: [] });
  expect((await ask(halo, other.cookie)).status).toBe(404);
});

test('customer text cannot inject content into the email', async () => {
  const o = await open(halo, { clients: [{ id: 'jane', name: '<img src=x onerror=1>', email: 'inject@example.com' }] });
  await ask(halo, o.cookie);
  expect(halo.mail.at(-1)!.html).not.toContain('<img');
});

test('without email it returns the link and says it was not sent', async () => {
  const quiet = await startHalo({ email: false });
  const o = await open(quiet);
  const r = await ask(quiet, o.cookie);
  expect(r).toMatchObject({ status: 200, body: { emailed: false } });
  expect((await quiet.call('GET', `/api/public/rate/${token(r)}`)).status).toBe(200);
  await quiet.close();
});
