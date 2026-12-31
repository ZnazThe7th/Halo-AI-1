import { afterAll, beforeAll, expect, test } from 'vitest';
import { startHalo, type Halo } from './support/halo';

let halo: Halo;
beforeAll(async () => { halo = await startHalo(); });
afterAll(() => halo.close());

const request = (email: string) => halo.call('POST', '/api/auth/reset/request', { body: { email } });
const confirm = (email: string, code: string, password = 'brand new password') =>
  halo.call('POST', '/api/auth/reset/confirm', { body: { email, code, password } });
const signIn = (email: string, password: string) => halo.call('POST', '/api/auth/email', { body: { email, password } });
const codeFor = (email: string) => halo.mail.filter((m) => m.to === email).at(-1)!.html.match(/\b\d{6}\b/)![0];
const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

test('the emailed code changes the password and signs out every device', async () => {
  const { email, cookie } = await halo.signup();
  expect((await request(email)).status).toBe(200);
  expect((await confirm(email, codeFor(email))).status).toBe(200);
  expect((await signIn(email, 'correct horse')).status).toBe(401);
  expect((await signIn(email, 'brand new password')).status).toBe(200);
  expect((await halo.call('GET', '/api/me', { cookie })).status).toBe(401);
});

test('a code works once', async () => {
  const { email } = await halo.signup();
  await request(email);
  const code = codeFor(email);
  await confirm(email, code);
  expect((await confirm(email, code, 'someone elses password')).status).toBe(400);
});

test('guessing the code is stopped after five tries, even with the right code', async () => {
  const { email } = await halo.signup();
  await request(email);
  const code = codeFor(email);
  for (let i = 0; i < 5; i++) expect((await confirm(email, wrong(code))).status).toBe(400);
  expect((await confirm(email, code)).status).toBe(429);
  expect((await signIn(email, 'correct horse')).status).toBe(200);
});

test('a code expires after 15 minutes', async () => {
  halo.setNow('2027-03-01T10:00:00Z');
  const { email } = await halo.signup();
  await request(email);
  halo.setNow('2027-03-01T10:16:00Z');
  expect((await confirm(email, codeFor(email))).status).toBe(400);
});

test('the reply never reveals whether an account exists', async () => {
  const { email } = await halo.signup();
  const [known, unknown] = [await request(email), await request('nobody@example.com')];
  expect(known.status).toBe(200);
  expect(unknown).toEqual({ ...known });
  expect(halo.mail.some((m) => m.to === 'nobody@example.com')).toBe(false);
});

test('without an email service it says so instead of pretending', async () => {
  const quiet = await startHalo({ email: false });
  const r = await quiet.call('POST', '/api/auth/reset/request', { body: { email: 'a@example.com' } });
  expect(r.status).toBe(503);
  await quiet.close();
});
