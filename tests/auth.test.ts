import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { account, startHalo, type Halo } from './support/halo';

let halo: Halo;
const realFetch = globalThis.fetch;
/** What Google says about each access token. */
const google: Record<string, { aud: string; email: string; email_verified: string }> = {
  'for-halo': { aud: 'halo-client-id', email: 'Google.User@example.com', email_verified: 'true' },
  'for-another-app': { aud: 'some-other-app', email: 'victim@example.com', email_verified: 'true' },
  'unverified': { aud: 'halo-client-id', email: 'victim@example.com', email_verified: 'false' },
};

beforeAll(async () => {
  process.env.VITE_GOOGLE_CLIENT_ID = 'halo-client-id';
  vi.stubGlobal('fetch', (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (!url.includes('googleapis.com')) return realFetch(input, init);
    const info = google[new URL(url).searchParams.get('access_token') ?? ''];
    return new Response(JSON.stringify(info ?? { error: 'invalid' }), { status: info ? 200 : 400 });
  }) as typeof fetch);
  halo = await startHalo();
});
afterAll(async () => { vi.unstubAllGlobals(); await halo.close(); });

test('a cookie made up from a known email address does not sign anyone in', async () => {
  const { email } = await halo.signup();
  const forged = `sessionId=session_1_x_${Buffer.from(email).toString('base64')}`;
  expect((await halo.call('GET', '/api/me', { cookie: forged })).status).toBe(401);
  expect((await halo.call('GET', '/api/load', { cookie: forged })).status).toBe(401);
});

test('a real session works on another server process', async () => {
  const { email, cookie } = await halo.signup();
  const r = await halo.call('GET', '/api/me', { cookie, base: await halo.another() });
  expect(r).toMatchObject({ status: 200, body: { email } });
});

test('a copied cookie stops working after logout', async () => {
  const { cookie } = await halo.signup();
  await halo.call('POST', '/api/logout', { cookie });
  expect((await halo.call('GET', '/api/me', { cookie, base: await halo.another() })).status).toBe(401);
});

test('a session expires after 30 days', async () => {
  halo.setNow('2027-01-01T00:00:00Z');
  const { cookie } = await halo.signup();
  halo.setNow('2027-01-30T00:00:00Z');
  expect((await halo.call('GET', '/api/me', { cookie })).status).toBe(200);
  halo.setNow('2027-02-01T00:00:00Z');
  expect((await halo.call('GET', '/api/me', { cookie })).status).toBe(401);
});

test('one account cannot see another account', async () => {
  const a = await halo.signup('a');
  const b = await halo.signup('b');
  const { body } = await halo.call('GET', '/api/load', { cookie: a.cookie });
  await halo.call('POST', '/api/save', { cookie: a.cookie, body: { revision: body.revision, ...account({ clients: [{ id: 'secret', name: 'Private' }] }) } });
  expect(JSON.stringify((await halo.call('GET', '/api/load', { cookie: b.cookie })).body)).not.toContain('Private');
});

test('Google sign-in accepts only verified emails with a token issued to Halo', async () => {
  const signIn = (accessToken: string) => halo.call('POST', '/api/auth/google', { body: { accessToken } });
  expect(await signIn('for-halo')).toMatchObject({ status: 200, body: { email: 'google.user@example.com' } });
  expect((await signIn('for-another-app')).status).toBe(401);
  expect((await signIn('unverified')).status).toBe(401);
  expect((await signIn('nonsense')).status).toBe(401);
});

test('password guessing is stopped, even with the right password', async () => {
  const { email } = await halo.signup();
  const attempt = (password: string) => halo.call('POST', '/api/auth/email', { body: { email, password }, ip: '203.0.113.9' });
  for (let i = 0; i < 10; i++) expect((await attempt('wrong')).status).toBe(401);
  expect((await attempt('correct horse')).status).toBe(429);
});

test('the public database key can read and change nothing', async () => {
  const { email } = await halo.signup();
  const anon = createClient(halo.db.url, halo.db.anonKey);
  for (const table of ['user_data', 'devices', 'savepoints', 'sessions', 'password_resets', 'rating_requests', 'rate_limits']) {
    const { data, error } = await anon.from(table).select('*');
    expect({ table, blocked: !!error, rows: data?.length ?? 0 }).toEqual({ table, blocked: true, rows: 0 });
  }
  const { error } = await anon.from('user_data').update({ password_hash: 'x' }).eq('email', email).select();
  expect(error).toBeTruthy();
  const { error: rpc } = await anon.rpc('hit_rate_limit', { p_key: 'k', p_max: 1, p_window_seconds: 60 });
  expect(rpc).toBeTruthy();
});
