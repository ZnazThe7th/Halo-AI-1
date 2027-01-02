/** Halo's card in a real browser. The official library plays the part of Claude's app around it. */
import { createRequire } from 'node:module';
import { AxeBuilder } from '@axe-core/playwright';
import { build } from 'esbuild';
import type { Browser, FrameLocator, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { CARD_PAGE } from '../server/claudeCard';

const require = createRequire(import.meta.url);
const load = (name: string) => { try { return require(name); } catch { return null; } };
const { chromium } = load('playwright') ?? load('playwright-core');
const CARD = { title: 'Move appointment', lines: ['Jane Doe, Piano Lesson', 'Tue, Jan 5, 2:00 PM to Thu, Jan 7, 3:00 PM', '<img src=x onerror="document.title=1">'], confirm: 'Confirm', leave: 'Leave as is' };
const SAID = { waiting: '', confirmed: 'Saved.', left: 'Left as is.', expired: 'This card has expired.' };

/** Claude's side of the conversation with the card. */
const CLAUDE = `
  import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
  window.start = async ({ html, theme, result }) => {
    const frame = document.querySelector('iframe');
    const bridge = new AppBridge(null, { name: 'Claude', version: '1' }, { serverTools: {}, updateModelContext: { text: {} } }, { hostContext: { theme } });
    bridge.oncalltool = (params) => window.callHalo(params);
    bridge.onsizechange = ({ height }) => { frame.style.height = height + 'px'; };
    bridge.onupdatemodelcontext = async (params) => { window.told = (window.told ?? []).concat(params.content[0].text); return {}; };
    bridge.onmessage = async () => { window.spoke = true; return {}; };
    bridge.oninitialized = () => { bridge.sendToolInput({ arguments: {} }); bridge.sendToolResult(result); };
    await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
    frame.srcdoc = html;
  };`;
let browser: Browser;
let script = '';
beforeAll(async () => {
  const [b, out] = await Promise.all([chromium.launch(), build({ stdin: { contents: CLAUDE, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', logLevel: 'silent' })]);
  browser = b; script = out.outputFiles[0].text;
});
afterAll(() => browser?.close());

type Call = { name: string; arguments: Record<string, unknown> };
/** Opens a card the way Claude does: in a closed-off frame that may not fetch anything. */
async function open(o: { theme?: string; width?: number; hidden?: object; halo?: (c: Call, state: string) => object | 'fail' } = {}) {
  const page = await (await browser.newContext({ viewport: { width: o.width ?? 390, height: 320 }, deviceScaleFactor: 2 })).newPage();
  page.setDefaultTimeout(5000);
  const calls: Call[] = [];
  let state = 'waiting';
  await page.exposeFunction('callHalo', async (c: Call) => {
    calls.push(c);
    const special = o.halo?.(c, state);
    if (special === 'fail') throw new Error('Out of reach');
    if (special) return special;
    if (c.name === 'settleCard') state = c.arguments.confirm ? 'confirmed' : 'left';
    return { content: [], structuredContent: { ...CARD, state, said: (SAID as any)[state] } };
  });
  await page.setContent(`<!doctype html><html lang="en"><title>Claude</title><body style="margin:0;background:${o.theme === 'dark' ? '#262624' : '#faf9f5'}"><iframe title="Halo" sandbox="allow-scripts" style="width:100%;border:0"></iframe></body></html>`);
  await page.addScriptTag({ content: script });
  const html = CARD_PAGE.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">`);
  await page.evaluate((x) => (window as any).start(x), { html, theme: o.theme ?? 'light', result: { content: [], structuredContent: { card: 'card-1' }, _meta: o.hidden ?? { 'halo/key': 'secret-1' } } });
  const card: FrameLocator = page.frameLocator('iframe');
  return { page, card, calls, told: () => page.evaluate(() => (window as any).told ?? []), confirm: card.getByRole('button', { name: 'Confirm' }), leave: card.getByRole('button', { name: 'Leave as is' }) };
}

test('the card shows what Halo wrote, as text, and fits its frame', async () => {
  const { page, card, calls, confirm } = await open();
  await card.getByRole('heading', { name: 'Move appointment' }).waitFor();
  for (const line of CARD.lines) await card.getByText(line, { exact: true }).waitFor();
  expect(calls).toEqual([{ name: 'openCard', arguments: { card: 'card-1' } }]);
  await confirm.waitFor();
  await expect.poll(() => page.frames()[1].evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  expect(await page.frames()[1].evaluate(() => document.images.length)).toBe(0);
});

test('Confirm is sent once with the hidden code, and the AI is told what happened', async () => {
  const { page, card, calls, confirm, leave, told } = await open();
  await confirm.dblclick();
  await card.getByRole('status').getByText('Saved.').waitFor();
  expect(calls.slice(1)).toEqual([{ name: 'settleCard', arguments: { card: 'card-1', key: 'secret-1', confirm: true } }]);
  expect(await confirm.count() + await leave.count()).toBe(0);
  expect(await told()).toEqual(['The person pressed Confirm on the Halo card "Move appointment". Halo says: Saved.']);
  expect(await page.evaluate(() => (window as any).spoke)).toBeUndefined(); // It never talks in the person's name
});

test('Leave as is changes nothing', async () => {
  const { card, calls, leave } = await open();
  await leave.click();
  await card.getByRole('status').getByText('Left as is.').waitFor();
  expect(calls[1].arguments).toMatchObject({ confirm: false });
});

test('a card that was answered before shows its answer and no buttons', async () => {
  const { card, confirm } = await open({ halo: () => ({ content: [], structuredContent: { ...CARD, state: 'confirmed', said: 'Saved.' } }) });
  await card.getByText('Saved.').waitFor();
  expect(await confirm.count()).toBe(0);
});

test('when Halo doesn’t answer, the card checks what really happened instead of guessing', async () => {
  let down = true;
  const { card, calls, confirm } = await open({ halo: (c) => (c.name === 'settleCard' ? 'fail' : calls.length > 1 ? (down ? 'fail' : { content: [], structuredContent: { ...CARD, state: 'confirmed', said: 'Saved.' } }) : undefined as never) });
  await confirm.click();
  await card.getByRole('alert').getByText('Halo didn’t answer, so this may or may not be saved.').waitFor();
  expect(await confirm.count()).toBe(0);
  down = false;
  await card.getByRole('button', { name: 'Check again' }).click();
  await card.getByText('Saved.').waitFor();
  expect(calls.filter((c) => c.name === 'settleCard')).toHaveLength(1);
});

test('Halo’s own refusal is shown, and a missing hidden code is named', async () => {
  const refused = await open({ halo: (c) => (c.name === 'settleCard' ? { isError: true, content: [{ type: 'text', text: 'Too many attempts.' }] } : undefined as never) });
  await refused.confirm.click();
  await refused.card.getByRole('alert').getByText('Too many attempts.').waitFor();
  const without = await open({ hidden: {} });
  await without.card.getByRole('alert').getByText('This Claude app didn’t pass on the card’s hidden code, so its buttons can’t work.').waitFor();
  expect(await without.confirm.count()).toBe(0);
});

test.each(['light', 'dark'])('the card is readable and easy to press in %s', async (theme) => {
  const { page, card, confirm, leave } = await open({ theme, width: 320 });
  await confirm.waitFor();
  for (const b of [confirm, leave]) { const box = (await b.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44); }
  const inside = page.frames()[1];
  expect(await inside.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(await inside.evaluate(() => Math.min(...[...document.querySelectorAll('h1,p,button')].map((e) => parseFloat(getComputedStyle(e).fontSize))))).toBeGreaterThanOrEqual(12);
  await page.evaluate(() => document.querySelector('iframe')!.setAttribute('sandbox', 'allow-scripts allow-same-origin'));
  const { violations } = await new AxeBuilder({ page: page as Page }).disableRules(['page-has-heading-one', 'landmark-one-main', 'region']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/card-${theme}.png` });
});
