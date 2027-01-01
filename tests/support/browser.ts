/**
 * Builds Halo, serves it with the real API and opens it in real browsers.
 * Needs a Chromium that Playwright can start (`npx playwright install chromium`).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { build } from 'vite';
import { account, startHalo, studio, type Halo } from './halo';

const require = createRequire(import.meta.url);
const load = (name: string) => { try { return require(name); } catch { return null; } };
const { chromium, devices } = load('playwright') ?? load('playwright-core');

export const DESK = { viewport: { width: 1280, height: 900 } };
export const PHONE = devices['iPhone 13'];
const allDay = { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, workingHours: { start: '00:00', end: '23:59' } };

export interface Site {
  halo: Halo;
  /** Anything that crashed a page. */
  problems: string[];
  open(path: string, o?: { phone?: boolean; at?: Date; reducedMotion?: boolean }): Promise<Page>;
  /** An owner with a business set up, and optionally some existing data. */
  newOwner(over?: Record<string, unknown>, business?: Record<string, unknown>): Promise<{ email: string; cookie: string }>;
  signIn(page: Page, email: string): Promise<void>;
  saved(cookie: string): Promise<any>;
  close(): Promise<void>;
}

export async function startSite(deps?: Record<string, unknown>): Promise<Site> {
  const dir = mkdtempSync(join(tmpdir(), 'halo-site-'));
  const [browser]: [Browser, unknown] = await Promise.all([chromium.launch(), build({ logLevel: 'silent', build: { outDir: dir, emptyOutDir: true } })]);
  const halo = await startHalo({ site: dir, deps });
  const problems: string[] = [];
  const saved = async (cookie: string) => (await halo.call('GET', '/api/load', { cookie })).body;
  return {
    halo, problems, saved,
    async open(path, { phone, at, reducedMotion } = {}) {
      const context = await browser.newContext({ ...(phone ? PHONE : DESK), serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'], reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
      context.setDefaultTimeout(8000); // Fail fast
      const page = await context.newPage();
      page.on('pageerror', (e) => problems.push(e.message));
      if (at) await page.clock.install({ time: at });
      await page.goto(halo.url + path);
      return page;
    },
    async newOwner(over = {}, business = allDay) {
      const o = await halo.signup();
      const { revision } = await saved(o.cookie);
      const r = await halo.call('POST', '/api/save', { cookie: o.cookie, body: { revision, ...account({ businessProfile: studio(business), ...over }) } });
      if (r.status !== 200) throw new Error(`could not set up the owner: ${JSON.stringify(r.body)}`);
      return o;
    },
    async signIn(page, email) {
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.getByPlaceholder('name@example.com').fill(email);
      await page.getByPlaceholder('••••••••').fill('correct horse');
      await page.locator('form').getByRole('button', { name: 'Sign In' }).click();
      await page.getByRole('button', { name: 'Sign out' }).waitFor();
    },
    async close() { await browser.close(); await halo.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}

/** Moves between the owner's screens, on a phone or a computer. */
export const goTo = (page: Page, screen: string) => page.getByRole('navigation').getByRole('button', { name: screen, exact: true }).click();
