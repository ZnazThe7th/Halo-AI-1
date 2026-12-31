/**
 * The whole journey in real browsers: the owner on a computer and the customer on a separate phone.
 * Needs a Chromium that Playwright can start (`npx playwright install chromium`).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { build } from 'vite';
import { account, startHalo, studio, type Halo } from './support/halo';

const require = createRequire(import.meta.url);
const load = (name: string) => { try { return require(name); } catch { return null; } };
const { chromium, devices } = load('playwright') ?? load('playwright-core');

const today = new Date().toLocaleDateString('en-CA');
const allDay = { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, workingHours: { start: '00:00', end: '23:59' } };
let browser: Browser;
let halo: Halo;
let site: string;
const problems: string[] = [];

beforeAll(async () => {
  site = mkdtempSync(join(tmpdir(), 'halo-site-'));
  const built = build({ logLevel: 'silent', build: { outDir: site, emptyOutDir: true } });
  [browser] = await Promise.all([chromium.launch(), built]);
  halo = await startHalo({ site });
});
afterAll(async () => { await browser?.close(); await halo?.close(); rmSync(site, { recursive: true, force: true }); });

async function open(path: string, phone = false): Promise<Page> {
  const context = await browser.newContext({ ...(phone ? devices['iPhone 13'] : { viewport: { width: 1280, height: 900 } }), serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  context.setDefaultTimeout(8000); // Fail fast
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(halo.url + path);
  return page;
}
/** An owner with a business set up, and optionally some existing data. */
async function newOwner(over: Record<string, unknown> = {}) {
  const o = await halo.signup();
  const { body } = await halo.call('GET', '/api/load', { cookie: o.cookie });
  await halo.call('POST', '/api/save', { cookie: o.cookie, body: { revision: body.revision, ...account({ businessProfile: studio(allDay), ...over }) } });
  return o;
}
async function signIn(page: Page, email: string) {
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.getByPlaceholder('name@example.com').fill(email);
  await page.getByPlaceholder('••••••••').fill('correct horse');
  await page.locator('form').getByRole('button', { name: 'Sign In' }).click();
  await page.getByRole('button', { name: 'Sign Out' }).waitFor();
}
const mailTo = (to: string) => halo.mail.filter((m) => m.to === to).at(-1)!;
const saved = async (cookie: string) => (await halo.call('GET', '/api/load', { cookie })).body;
const visit = (o: object) => ({ id: 'v', clientId: 'c', clientName: 'Jane Doe', serviceId: 'piano', date: today, time: '10:00', status: 'CONFIRMED', ...o });

test.concurrent('a customer books from the copied link and the owner sees it without reloading', async () => {
  const owner = await newOwner();
  const desk = await open('/');
  await signIn(desk, owner.email);
  await desk.getByRole('button', { name: 'Clients', exact: true }).first().click();
  await desk.getByRole('button', { name: 'Copy Booking Link' }).click();
  await desk.getByText('Copied', { exact: true }).waitFor();
  const link = await desk.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/book\/harmony-studio/);

  const phone = await open(new URL(link).pathname, true);
  await phone.getByRole('button', { name: /Piano Lesson/ }).click();
  const tomorrow = await phone.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toLocaleDateString('en-CA'); });
  await phone.getByLabel(/date/i).fill(tomorrow);
  await phone.getByRole('button', { name: '10:00 AM' }).click();
  await phone.getByRole('button', { name: /next/i }).click();
  await phone.getByLabel(/name/i).fill('Jane Doe');
  await phone.getByLabel(/email/i).fill('jane@example.com');
  await phone.getByRole('button', { name: /confirm booking/i }).click();
  await phone.getByRole('heading', { name: /confirmed|booked/i }).waitFor();

  // It appears for the owner without reloading the page.
  await desk.getByRole('button', { name: 'Dashboard' }).click();
  await desk.evaluate(() => window.dispatchEvent(new Event('focus')));
  await desk.getByText('Jane Doe').first().waitFor();
  const booked = (await saved(owner.cookie)).appointments;
  expect(booked).toHaveLength(1);
  expect(booked[0]).toMatchObject({ clientName: 'Jane Doe', date: tomorrow, time: '10:00', source: 'ONLINE' });
}, 60_000);

test.concurrent('completing a visit emails a rating link that works, and revenue is the same everywhere', async () => {
  const owner = await newOwner({ clients: [{ id: 'c', name: 'Jane Doe', email: 'rate-me@example.com', notes: [] }], appointments: [visit({})], bonusEntries: [{ id: 'b', description: 'Tip', amount: 20, date: today }] });
  const desk = await open('/');
  await signIn(desk, owner.email);
  await desk.getByRole('button', { name: /complete/i }).first().click();
  await desk.getByText(/emailed.*jane doe|jane doe.*emailed/i).waitFor();

  const path = mailTo('rate-me@example.com').html.match(/\/rate\/[\w-]+/)![0];
  const phone = await open(path, true);
  await phone.getByText('Harmony Studio').first().waitFor();
  await phone.getByRole('radio', { name: '5 stars' }).check({ force: true });
  await phone.getByRole('button', { name: /submit|send/i }).click();
  await phone.getByRole('heading', { name: /thank you/i }).waitFor();
  expect((await saved(owner.cookie)).ratings).toMatchObject([{ businessRating: 5 }]);

  // 75 for the lesson plus a 20 tip, the same everywhere.
  await desk.getByText('$95').first().waitFor();
  await desk.getByRole('button', { name: 'My Business' }).click();
  await desk.getByText('$95.00').first().waitFor();
}, 60_000);

test.concurrent('completing one visit of a repeating appointment also asks for a rating', async () => {
  const owner = await newOwner({ clients: [{ id: 'c', name: 'Jane Doe', email: 'weekly@example.com', notes: [] }], appointments: [visit({ recurrence: { frequency: 'WEEKLY', interval: 1 } })] });
  const desk = await open('/');
  await signIn(desk, owner.email);
  await desk.getByRole('button', { name: /complete/i }).first().click();
  await desk.getByText(/emailed.*jane doe|jane doe.*emailed/i).waitFor();
  expect(mailTo('weekly@example.com').html).toContain('/rate/');
}, 60_000);

test.concurrent('if loading fails, the owner sees an error and nothing is overwritten', async () => {
  const owner = await newOwner({ clients: [{ id: 'c', name: 'Precious Client', email: '', notes: [] }] });
  const desk = await open('/');
  await desk.route('**/api/load*', (r) => r.fulfill({ status: 500, body: '{}' }));
  let saves = 0;
  desk.on('request', (r) => { if (r.url().includes('/api/save')) saves++; });
  await desk.getByRole('button', { name: 'Sign In' }).click();
  await desk.getByPlaceholder('name@example.com').fill(owner.email);
  await desk.getByPlaceholder('••••••••').fill('correct horse');
  await desk.locator('form').getByRole('button', { name: 'Sign In' }).click();
  await desk.getByText(/couldn.t load your data/i).waitFor();
  await desk.waitForTimeout(2500);
  expect(saves).toBe(0);
  expect((await saved(owner.cookie)).clients).toHaveLength(1);
  await desk.unroute('**/api/load*');
  await desk.getByRole('button', { name: /try again/i }).click();
  await desk.getByRole('button', { name: 'Clients', exact: true }).first().click();
  await desk.getByText('Precious Client').waitFor();
}, 60_000);

test.concurrent('a new owner can sign up and their business is saved', async () => {
  const desk = await open('/');
  const email = `new-${Date.now()}@example.com`;
  await desk.getByRole('button', { name: 'Sign In' }).click();
  await desk.getByRole('button', { name: /sign up$/i }).click();
  await desk.getByPlaceholder('John Doe').fill('Robin');
  await desk.getByPlaceholder("John's Barbershop").fill('Robin Cuts');
  await desk.getByPlaceholder('name@example.com').fill(email);
  await desk.getByPlaceholder('••••••••').fill('correct horse');
  await desk.getByRole('button', { name: 'Create Account' }).click();
  await desk.getByText('Welcome, Robin').waitFor();
  await expect.poll(async () => {
    const r = await halo.call('POST', '/api/auth/email', { body: { email, password: 'correct horse' } });
    return (await saved(r.cookie!)).businessProfile?.name;
  }, { timeout: 8000 }).toBe('Robin Cuts');
}, 60_000);

test.concurrent('a forgotten password can really be reset', async () => {
  const owner = await newOwner();
  const desk = await open('/');
  await desk.getByRole('button', { name: 'Sign In' }).click();
  await desk.getByRole('button', { name: /forgot/i }).click();
  await desk.getByPlaceholder('name@example.com').fill(owner.email);
  await desk.getByRole('button', { name: /send reset code/i }).click();
  await desk.getByPlaceholder('123456').waitFor();
  const code = mailTo(owner.email).html.match(/\b\d{6}\b/)![0];
  await desk.getByPlaceholder('123456').fill(code);
  await desk.getByPlaceholder('New secure password').fill('a brand new one');
  await desk.getByRole('button', { name: /set new password/i }).click();
  await desk.getByText(/password (changed|reset)/i).waitFor();
  expect((await halo.call('POST', '/api/auth/email', { body: { email: owner.email, password: 'a brand new one' } })).status).toBe(200);
}, 60_000);

test('no page crashed along the way', () => { expect(problems).toEqual([]); });
