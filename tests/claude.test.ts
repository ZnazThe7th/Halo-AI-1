/** Connecting Claude through the real API. The official client library plays Claude. */
import { createHash, randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { EXTENSION_ID, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { startHalo, type Halo } from './support/halo';

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const CLAUDE = 'https://claude.ai/oauth/mcp-client-metadata';
const NOW = '2027-01-04T12:00:00Z';
const MINUTE = 60_000;
let halo: Halo;
beforeAll(async () => { halo = await startHalo(); });
beforeEach(() => halo.setNow(NOW));
afterAll(() => halo.close());

const later = (minutes: number) => halo.setNow(new Date(Date.parse(NOW) + minutes * MINUTE).toISOString());
const CARDS = { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } };

/** What Claude puts in the address it opens. */
function asking(over: Record<string, string> = {}) {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, request: {
    response_type: 'code', client_id: CLAUDE, redirect_uri: CALLBACK, state: 'abc 123', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), scope: 'halo', resource: `${halo.url}/mcp`, ...over,
  } };
}
const approve = (cookie: string | undefined, request: object, allow = true) => halo.call('POST', '/api/claude/approve', { cookie, body: { request, allow } });
async function token(form: Record<string, string>) {
  const res = await fetch(`${halo.url}/api/claude/token`, { method: 'POST', body: new URLSearchParams(form) });
  return { status: res.status, body: await res.json() as any };
}
async function connect(who?: { email: string; cookie: string }) {
  const owner = who ?? await halo.signup();
  const { verifier, request } = asking();
  const { body } = await approve(owner.cookie, request);
  const code = new URL(body.redirect).searchParams.get('code')!;
  const redeem = (over: Record<string, string> = {}) => token({ grant_type: 'authorization_code', client_id: CLAUDE, redirect_uri: CALLBACK, code, code_verifier: verifier, resource: `${halo.url}/mcp`, ...over });
  return { owner, code, redeem };
}
const renew = (refresh_token: string, over: Record<string, string> = {}) => token({ grant_type: 'refresh_token', client_id: CLAUDE, refresh_token, ...over });
const raw = (key: string | null, body: object = { jsonrpc: '2.0', id: 1, method: 'tools/list' }) => fetch(`${halo.url}/mcp`, {
  method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body),
});
const works = async (key: string) => (await raw(key)).status;
async function claude(key: string, capabilities: object = CARDS) {
  const client = new Client({ name: 'claude', version: '1' }, { capabilities });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${halo.url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}
const signedIn = async (who?: { email: string; cookie: string }) => { const c = await connect(who); const { body } = await c.redeem(); return { ...c, key: body.access_token as string, refresh: body.refresh_token as string }; };
const showCard = async (key: string) => { const r: any = await (await claude(key)).callTool({ name: 'showTestCard', arguments: {} }); return { card: r.structuredContent.card as string, key: r._meta['halo/key'] as string, r }; };
const press = async (key: string, name: string, args: Record<string, unknown>): Promise<any> => (await claude(key)).callTool({ name, arguments: args });

// ---- Connecting ----

test('the official client finds its way in from the address alone, and gets a key after the person agrees', async () => {
  const owner = await halo.signup();
  const kept: any = {};
  let opened: URL | undefined;
  const provider: any = {
    redirectUrl: CALLBACK, clientMetadataUrl: CLAUDE,
    clientMetadata: { redirect_uris: [CALLBACK], client_name: 'Claude', token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] },
    state: () => 'from-claude',
    clientInformation: () => kept.client, saveClientInformation: (c: object) => { kept.client = c; },
    tokens: () => kept.tokens, saveTokens: (t: object) => { kept.tokens = t; },
    codeVerifier: () => kept.verifier, saveCodeVerifier: (v: string) => { kept.verifier = v; },
    discoveryState: () => kept.discovery, saveDiscoveryState: (d: object) => { kept.discovery = d; },
    redirectToAuthorization: (u: URL) => { opened = u; },
  };
  const transport = () => new StreamableHTTPClientTransport(new URL(`${halo.url}/mcp`), { authProvider: provider });
  const first = transport();
  await expect(new Client({ name: 'claude', version: '1' }).connect(first)).rejects.toThrow();
  expect(opened!.origin + opened!.pathname).toBe(`${halo.url}/connect`);
  const request = Object.fromEntries(opened!.searchParams);
  expect(request).toMatchObject({ client_id: CLAUDE, code_challenge_method: 'S256', resource: `${halo.url}/mcp` });

  expect((await halo.call('GET', `/api/claude/request${opened!.search}`)).status).toBe(200);
  const back = new URL((await approve(owner.cookie, request)).body.redirect);
  expect(back.origin + back.pathname).toBe(CALLBACK);
  expect(Object.fromEntries(back.searchParams)).toMatchObject({ state: 'from-claude', iss: halo.url });
  await first.finishAuth(back.searchParams);

  const client = new Client({ name: 'claude', version: '1' });
  await client.connect(transport());
  expect((await client.listTools()).tools.map((t) => t.name)).toContain('showTestCard');
  expect((await halo.call('GET', '/api/claude', { cookie: owner.cookie })).body).toMatchObject({ address: `${halo.url}/mcp`, connected: { lastUsed: new Date(NOW).toISOString() } });
});

test('saying no sends Claude away without a key', async () => {
  const { body } = await approve(undefined, asking().request, false);
  const back = new URL(body.redirect);
  expect(Object.fromEntries(back.searchParams)).toEqual({ error: 'access_denied', state: 'abc 123', iss: halo.url });
});

test('nobody is connected without being signed in to Halo', async () => {
  expect((await approve(undefined, asking().request)).status).toBe(401);
});

test.each<[string, Record<string, string>]>([
  ['another return address', { redirect_uri: 'https://evil.example/callback' }],
  ['a return address that only starts like Claude’s', { redirect_uri: `${CALLBACK}.evil.example` }],
  ['another app', { client_id: 'https://evil.example/client' }],
  ['an app that only looks like Claude', { client_id: 'https://claude.ai.evil.example/client' }],
  ['an address that isn’t secure', { client_id: 'http://claude.ai/client' }],
  ['no proof key', { code_challenge: '' }],
  ['a weak proof key', { code_challenge_method: 'plain' }],
  ['another service', { resource: 'https://evil.example/mcp' }],
  ['another kind of answer', { response_type: 'token' }],
])('a request with %s is refused before and after the person agrees', async (_what, over) => {
  const { request } = asking(over);
  const owner = await halo.signup();
  expect((await halo.call('GET', `/api/claude/request?${new URLSearchParams(request)}`)).status).toBe(400);
  const r = await approve(owner.cookie, request);
  expect(r.status).toBe(400);
  expect(r.body.redirect).toBeUndefined();
});

// ---- Keys ----

test('a code works once, for five minutes, and only for who asked for it', async () => {
  const wrong = await connect();
  for (const over of [{ code_verifier: 'x'.repeat(43) }, { client_id: 'https://claude.ai/other' }, { redirect_uri: 'https://evil.example' }, { resource: 'https://evil.example/mcp' }, { code: 'nope' }, { code_verifier: '' }]) {
    expect(await wrong.redeem(over as any)).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
  }
  const ok = await wrong.redeem();
  expect(ok).toMatchObject({ status: 200, body: { token_type: 'Bearer', expires_in: 3600, scope: 'halo' } });
  expect(await works(ok.body.access_token)).toBe(200);
  // Someone else has the code too, so the connection can't be trusted any more
  expect((await wrong.redeem()).body.error).toBe('invalid_grant');
  expect(await works(ok.body.access_token)).toBe(401);

  const slow = await connect();
  later(6);
  expect((await slow.redeem()).body.error).toBe('invalid_grant');
});

test('a code used twice at the same moment gives one key at most', async () => {
  const c = await connect();
  const replies = await Promise.all([c.redeem(), c.redeem(), c.redeem()]);
  expect(replies.filter((r) => r.status === 200).length).toBeLessThanOrEqual(1);
});

test('without a good key Halo says where to ask for one, and nothing else', async () => {
  for (const key of [null, 'made-up', '']) {
    const res = await raw(key);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain(`resource_metadata="${halo.url}/.well-known/oauth-protected-resource/mcp"`);
    expect(await res.text()).not.toContain('showTestCard');
  }
  const owner = await halo.signup(); // A Halo sign-in isn't a key for Claude
  expect((await halo.call('POST', '/mcp', { cookie: owner.cookie, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).status).toBe(401);
  const { key } = await signedIn(); // And the other way round
  expect((await fetch(`${halo.url}/api/load`, { headers: { authorization: `Bearer ${key}` } })).status).toBe(401);
  expect((await halo.call('GET', '/api/load', { cookie: `sessionId=${key}` })).status).toBe(401);
});

test('a key lasts an hour and is renewed with one that changes each time', async () => {
  const c = await signedIn();
  later(61);
  expect(await works(c.key)).toBe(401);
  const second = await renew(c.refresh);
  expect(second.status).toBe(200);
  expect(await works(second.body.access_token)).toBe(200);
  expect(second.body.refresh_token).not.toBe(c.refresh);
  expect((await renew(second.body.refresh_token, { client_id: 'https://claude.ai/other' })).body.error).toBe('invalid_grant');
  // The old one again, straight away: two of Claude's computers asked at once
  expect((await renew(c.refresh)).body.error).toBe('invalid_grant');
  expect(await works(second.body.access_token)).toBe(200);
  // The old one again, later: someone else has it
  later(70);
  expect((await renew(c.refresh)).body.error).toBe('invalid_grant');
  expect(await works(second.body.access_token)).toBe(401);
  expect((await renew(second.body.refresh_token)).body.error).toBe('invalid_grant');
});

test('a connection ends after 90 days without use', async () => {
  const c = await signedIn();
  later(89 * 24 * 60);
  const next = await renew(c.refresh);
  expect(next.status).toBe(200);
  later((89 + 91) * 24 * 60);
  expect((await renew(next.body.refresh_token)).body.error).toBe('invalid_grant');
});

test('other kinds of requests for a key are refused', async () => {
  expect(await token({ grant_type: 'password', username: 'a', password: 'b' })).toMatchObject({ status: 400, body: { error: 'unsupported_grant_type' } });
  expect(await token({})).toMatchObject({ status: 400 });
  expect(await token({ grant_type: 'refresh_token', client_id: CLAUDE })).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
});

test('disconnecting works at once, and only for the person who does it', async () => {
  const [a, b] = [await signedIn(), await signedIn()];
  const card = await showCard(a.key);
  expect((await halo.call('DELETE', '/api/claude', { cookie: a.owner.cookie })).status).toBe(200);
  expect(await works(a.key)).toBe(401);
  expect((await renew(a.refresh)).body.error).toBe('invalid_grant');
  expect((await halo.call('GET', '/api/claude', { cookie: a.owner.cookie })).body.connected).toBeNull();
  expect(await works(b.key)).toBe(200);
  const again = await signedIn(a.owner); // Its cards went with it
  expect((await press(again.key, 'openCard', { card: card.card })).structuredContent.state).toBe('expired');
  expect((await halo.call('GET', '/api/claude')).status).toBe(401);
  expect((await halo.call('DELETE', '/api/claude')).status).toBe(401);
});

test('connecting again replaces the connection from before', async () => {
  const first = await signedIn();
  const second = await signedIn(first.owner);
  expect(await works(first.key)).toBe(401);
  expect(await works(second.key)).toBe(200);
});

test('a password reset ends the connection', async () => {
  const c = await signedIn();
  await halo.call('POST', '/api/auth/reset/request', { body: { email: c.owner.email } });
  const code = halo.mail.at(-1)!.html.match(/\b\d{6}\b/)![0];
  expect((await halo.call('POST', '/api/auth/reset/confirm', { body: { email: c.owner.email, code, password: 'another password' } })).status).toBe(200);
  expect(await works(c.key)).toBe(401);
});

test('a copy of the database holds no key that works', async () => {
  const c = await signedIn();
  const card = await showCard(c.key);
  const dump = JSON.stringify(await Promise.all(['claude_connections', 'claude_cards'].map(async (t) => (await fetch(`${halo.db.url}/rest/v1/${t}?select=*`, { headers: { apikey: 'service' } })).json())));
  expect(dump).toContain(card.card);
  for (const secret of [c.key, c.refresh, c.code, card.key]) expect(dump).not.toContain(secret);
  for (const t of ['claude_connections', 'claude_cards']) expect((await fetch(`${halo.db.url}/rest/v1/${t}?select=*`, { headers: { apikey: 'anon' } })).status).toBe(401);
});

// ---- The test card ----

test('Claude sees one harmless action, and the button’s action is marked as not for the AI', async () => {
  const { key } = await signedIn();
  const { tools } = await (await claude(key)).listTools();
  const forAi = tools.filter((t: any) => t._meta?.ui?.visibility?.join() !== 'app');
  expect(forAi.map((t) => t.name)).toEqual(['showTestCard']);
  expect(tools.map((t) => t.name).sort()).toEqual(['openCard', 'settleCard', 'showTestCard']);
  const uri = (forAi[0] as any)._meta.ui.resourceUri;
  const { contents } = await (await claude(key)).readResource({ uri });
  expect(contents[0]).toMatchObject({ uri, mimeType: RESOURCE_MIME_TYPE });
  expect((contents[0] as any).text).toMatch(/^<!doctype html>/i);
});

test('a card is settled once, with its code, and its answer stays', async () => {
  const { key } = await signedIn();
  const c = await showCard(key);
  expect(JSON.stringify([c.r.content, c.r.structuredContent])).not.toContain(c.key); // Only the hidden part has it
  expect(c.r.content[0].text).toMatch(/only the person/i);
  const open = async (over = {}) => (await press(key, 'openCard', { card: c.card, key: c.key, ...over })).structuredContent;
  expect(await open()).toMatchObject({ state: 'waiting', title: 'Test card' });

  const bad = await press(key, 'settleCard', { card: c.card, key: 'guess', confirm: true });
  expect(bad.isError).toBe(true);
  expect((await open()).state).toBe('waiting');

  expect((await press(key, 'settleCard', { card: c.card, key: c.key, confirm: true })).structuredContent.state).toBe('confirmed');
  expect((await press(key, 'settleCard', { card: c.card, key: c.key, confirm: false })).structuredContent.state).toBe('confirmed');
  expect((await open()).state).toBe('confirmed');

  const second = await showCard(key);
  expect((await press(key, 'settleCard', { card: second.card, key: second.key, confirm: false })).structuredContent.state).toBe('left');
});

test('a card stops working after an hour, and is then removed', async () => {
  const c = await signedIn();
  const old = await showCard(c.key);
  later(59);
  expect((await press(c.key, 'openCard', { card: old.card })).structuredContent.state).toBe('waiting');
  later(61);
  const key = (await renew(c.refresh)).body.access_token;
  expect((await press(key, 'settleCard', { card: old.card, key: old.key, confirm: true })).structuredContent.state).toBe('expired');
  await showCard(key);
  const rows = await (await fetch(`${halo.db.url}/rest/v1/claude_cards?select=id&id=eq.${old.card}`, { headers: { apikey: 'service' } })).json();
  expect(rows).toEqual([]);
});

test('a card belongs to one account', async () => {
  const [a, b] = [await signedIn(), await signedIn()];
  const card = await showCard(a.key);
  expect((await press(b.key, 'openCard', { card: card.card })).structuredContent.state).toBe('expired');
  expect((await press(b.key, 'settleCard', { card: card.card, key: card.key, confirm: true })).structuredContent.state).toBe('expired');
  expect((await press(a.key, 'openCard', { card: card.card })).structuredContent.state).toBe('waiting');
  for (const nonsense of ['not-a-card', "' or 1=1", '']) expect((await press(a.key, 'openCard', { card: nonsense })).structuredContent.state).toBe('expired');
});

test('Halo remembers whether this Claude app can show cards', async () => {
  const c = await signedIn();
  const shows = async () => (await (await fetch(`${halo.db.url}/rest/v1/claude_connections?select=shows_cards&user_email=eq.${encodeURIComponent(c.owner.email)}`, { headers: { apikey: 'service' } })).json())[0].shows_cards;
  await claude(c.key);
  expect(await shows()).toBe(true);
  await claude(c.key, {});
  expect(await shows()).toBe(false);
});

test('at most 180 requests an hour, and looking at the list doesn’t count', async () => {
  const c = await signedIn();
  const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'openCard', arguments: { card: 'x' } } };
  for (let i = 0; i < 180; i += 30) for (const r of await Promise.all(Array.from({ length: 30 }, () => raw(c.key, call)))) expect(r.status).toBe(200);
  expect(await (await raw(c.key, call)).text()).toMatch(/too many/i);
  expect(await works(c.key)).toBe(200);
  const other = await signedIn();
  expect(await (await raw(other.key, call)).text()).not.toMatch(/too many/i);
}, 20_000);

test('the connection address answers only what it should', async () => {
  for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) expect((await halo.call('GET', path)).body).toMatchObject({ resource: `${halo.url}/mcp`, authorization_servers: [halo.url] });
  expect((await halo.call('GET', '/.well-known/oauth-authorization-server')).body).toMatchObject({
    issuer: halo.url, authorization_endpoint: `${halo.url}/connect`, token_endpoint: `${halo.url}/api/claude/token`,
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], client_id_metadata_document_supported: true,
  });
  const { key } = await signedIn();
  expect((await fetch(`${halo.url}/mcp`, { headers: { authorization: `Bearer ${key}`, accept: 'text/event-stream' } })).status).toBe(405);
  expect((await raw(key)).headers.get('cache-control')).toBe('no-store');
});
