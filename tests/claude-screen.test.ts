/** Connecting Claude in real browsers. A stand-in page plays Claude when Halo sends the person back. */
import { createHash, randomBytes } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startSite, type Site } from './support/browser';

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const CLAUDE = 'https://claude.ai/oauth/mcp-client-metadata';
let site: Site;
beforeAll(async () => { site = await startSite(); });
afterAll(() => site?.close());

const verifier = randomBytes(32).toString('base64url');
const asking = (over: object = {}) => `/connect?${new URLSearchParams({
  response_type: 'code', client_id: CLAUDE, redirect_uri: CALLBACK, state: 'from-claude', code_challenge_method: 'S256',
  code_challenge: createHash('sha256').update(verifier).digest('base64url'), scope: 'halo', resource: `${site.halo.url}/mcp`, ...over,
})}`;
const open = async (path: string, o: object = {}) => {
  const page = await site.open('/', o);
  await page.context().route('https://claude.ai/**', (r) => r.fulfill({ contentType: 'text/html', body: 'Back in Claude' }));
  await page.goto(site.halo.url + path);
  return page;
};
const sheet = (page: Page) => page.getByRole('dialog');
const back = async (page: Page) => { await page.waitForURL(/^https:\/\/claude\.ai/); return Object.fromEntries(new URL(page.url()).searchParams); };
async function connectedKey(cookie: string) {
  const request = Object.fromEntries(new URLSearchParams(asking().split('?')[1]));
  const { body } = await site.halo.call('POST', '/api/claude/approve', { cookie, body: { request, allow: true } });
  const res = await fetch(`${site.halo.url}/api/claude/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: CLAUDE, redirect_uri: CALLBACK, code: new URL(body.redirect).searchParams.get('code')!, code_verifier: verifier }) });
  return (await res.json() as any).access_token as string;
}
const works = async (key: string) => (await fetch(`${site.halo.url}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })).status === 200;

test.concurrent('someone signed out signs in, sees what Claude gets, and goes back to Claude connected', async () => {
  const o = await site.newOwner();
  const page = await open(asking(), { phone: true });
  const zones: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/claude/approve')) zones.push(r.postDataJSON().timezone); });
  await sheet(page).getByRole('heading', { name: 'Connect Claude?' }).waitFor();
  await sheet(page).getByText('Phone numbers, emails and notes').waitFor();
  await sheet(page).getByText('For now Claude can only look things up. It can’t change anything in Halo.').waitFor();
  expect(await sheet(page).getByText(/test|prepare/i).count()).toBe(0);
  expect(await sheet(page).getByRole('button', { name: 'Connect', exact: true }).count()).toBe(0);
  await sheet(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByPlaceholder('name@example.com').fill(o.email);
  await page.getByPlaceholder('••••••••').fill('correct horse');
  await page.locator('form').getByRole('button', { name: 'Sign In' }).click();
  await sheet(page).getByText(`You’re signed in as ${o.email}.`).waitFor();
  const connect = (await sheet(page).getByRole('button', { name: 'Connect', exact: true }).boundingBox())!;
  expect(connect.y + connect.height).toBeLessThanOrEqual(page.viewportSize()!.height); // Without scrolling
  await sheet(page).getByRole('button', { name: 'Connect', exact: true }).click();
  const answer = await back(page);
  expect(zones).toEqual([await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)]); // So that "today" is right in Claude
  expect(answer).toMatchObject({ state: 'from-claude', iss: site.halo.url });
  expect(answer.code).toMatch(/^[\w-]{43}$/);
});

test.concurrent('someone who cancels goes back to Claude with nothing connected', async () => {
  const o = await site.newOwner();
  const page = await open('/');
  await site.signIn(page, o.email);
  await page.goto(site.halo.url + asking());
  await sheet(page).getByRole('button', { name: 'Cancel' }).click();
  expect(await back(page)).toEqual({ error: 'access_denied', state: 'from-claude', iss: site.halo.url });
  expect((await site.halo.call('GET', '/api/claude', { cookie: o.cookie })).body.connected).toBeNull();
});

test.concurrent('a request that isn’t from Claude offers nothing to press', async () => {
  const page = await open(asking({ redirect_uri: 'https://evil.example/' }));
  await sheet(page).getByRole('alert').getByText('This request didn\'t come from Claude, so Halo stopped it.').waitFor();
  expect(await sheet(page).getByRole('button', { name: /^(Connect|Sign in|Cancel)$/ }).count()).toBe(0);
  await sheet(page).getByRole('button', { name: 'Go to Halo' }).click();
  await page.getByRole('button', { name: 'Try demo' }).waitFor();
  expect(new URL(page.url()).pathname).toBe('/');
});

test.concurrent('the page without a request gives the address, and disconnects at once after asking', async () => {
  const o = await site.newOwner();
  const page = await open('/');
  await site.signIn(page, o.email);
  await page.goto(`${site.halo.url}/connect`);
  await sheet(page).getByText('Not connected').waitFor();
  expect(await sheet(page).getByLabel('Halo’s address for Claude').inputValue()).toBe(`${site.halo.url}/mcp`);
  await sheet(page).getByRole('button', { name: 'Copy' }).click();
  await sheet(page).getByRole('button', { name: 'Copied' }).waitFor();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${site.halo.url}/mcp`);

  const key = await connectedKey(o.cookie);
  await page.reload();
  await sheet(page).getByText(/^Connected\. Last used/).waitFor();
  await sheet(page).getByRole('button', { name: 'Disconnect' }).click();
  await sheet(page).getByText('stays in your Claude chats').waitFor();
  expect(await works(key)).toBe(true);
  await sheet(page).getByRole('button', { name: 'Keep it' }).click();
  await sheet(page).getByRole('button', { name: 'Disconnect' }).click();
  await sheet(page).getByRole('button', { name: 'Disconnect' }).click();
  await sheet(page).getByText('Not connected').waitFor();
  expect(await works(key)).toBe(false);
});

test.concurrent.each(['light', 'dark'])('both pages are readable and easy to press on a phone in %s', async (theme) => {
  const o = await site.newOwner({}, { timezone: 'America/New_York', workingHours: { start: '09:00', end: '18:00' }, themePreference: theme });
  const page = await open('/', { phone: true, reducedMotion: true });
  await site.signIn(page, o.email);
  for (const [path, name, ready] of [[asking(), 'asking', 'Cancel'], ['/connect', 'manage', 'Copy']]) {
    await page.goto(site.halo.url + path);
    await sheet(page).getByRole('button', { name: ready, exact: true }).waitFor();
    await page.waitForTimeout(400);
    const { violations } = await new AxeBuilder({ page }).include('dialog').analyze();
    expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact!)).map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
    const small = await sheet(page).evaluate((d) => [...d.querySelectorAll('button, input')].filter((e) => e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44).length);
    expect(small).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${theme}.png` });
  }
});

test('no page crashed', () => expect(site.problems).toEqual([]));
