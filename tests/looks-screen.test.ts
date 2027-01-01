/** Choosing a look in a real browser. */
import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { ART_LIMITS, DESIGNS } from '../shared/look';
import { goTo, startSite, type Site } from './support/browser';
import { busyTeam } from './support/team';

const NOW = new Date('2027-01-05T10:20:00');
let site: Site;
beforeAll(async () => { site = await startSite(); site.halo.setNow(NOW.toISOString()); });
afterAll(() => site?.close());

const visit = (id: string, clientName: string, time: string, o: object = {}) => ({ id, clientId: id, clientName, serviceId: 'piano', date: '2027-01-05', time, status: 'CONFIRMED', ...o });
const day = { appointments: [visit('a', 'Sarah Chen', '09:00'), visit('b', 'Emily Park', '11:00'), visit('c', 'Marcus Johnson', '14:00', { status: 'PENDING' }), visit('d', 'Done Dana', '08:00', { status: 'COMPLETED' })],
  timeEntries: [['a', '08:00', '08:50'], ['b', '09:00']].map(([id, start, finish]) => ({ id, taskTypeId: 't', task: 'Email', rate: 600, client: 'Smith case', date: '2027-01-05', startedAt: new Date(`2027-01-05T${start}:00`).toISOString(), finishedAt: finish && new Date(`2027-01-05T${finish}:00`).toISOString() })) };
const openLooks = async (page: Page) => { await goTo(page, 'Settings'); await page.getByRole('button', { name: 'Change your look' }).click(); return page.getByRole('dialog'); };
const pick = (dialog: ReturnType<Page['getByRole']>, name: string) => dialog.locator('label', { has: dialog.page().getByRole('radio', { name, exact: true }) }).click();
const pageColor = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--page').trim());
const art = (page: Page) => page.getByTestId('wallpaper').locator('img');

test.concurrent('a look follows the person to their other devices, and nobody else gets it', async ({ expect }) => {
  const [me, other] = [await site.newOwner(day), await site.newOwner(day)];
  const phone = await site.open('/', { phone: true, at: NOW });
  await site.signIn(phone, me.email);
  const dialog = await openLooks(phone);
  await pick(dialog, 'Midnight');
  await pick(dialog, 'Dragon');
  await art(phone).waitFor();
  await expect.poll(async () => (await site.halo.call('GET', '/api/look', { cookie: me.cookie })).body.look).toEqual({ color: await pageColor(phone), design: 'dragon' });

  const computer = await site.open('/', { at: NOW });
  await site.signIn(computer, me.email);
  await art(computer).waitFor();
  expect(await pageColor(computer)).toBe(await pageColor(phone));
  await computer.reload();
  await art(computer).waitFor();

  // Signing out on a shared computer leaves nothing behind for the next person.
  await computer.getByRole('button', { name: 'Sign out' }).click();
  await computer.getByRole('button', { name: 'Sign in' }).waitFor();
  expect(await art(computer).count()).toBe(0);
  await site.signIn(computer, other.email);
  await computer.getByText('Emily Park').first().waitFor();
  expect(await art(computer).count()).toBe(0);
});

test.concurrent('a look chosen without a connection is saved later', async ({ expect }) => {
  const me = await site.newOwner(day);
  const page = await site.open('/', { at: NOW });
  await site.signIn(page, me.email);
  await page.route('**/api/look', (r) => r.abort());
  await pick(await openLooks(page), 'Lotus');
  await art(page).waitFor();
  await page.clock.runFor(1000);
  await page.getByText('Kept on this device for now').waitFor();
  await page.unroute('**/api/look');
  await page.reload();
  await art(page).waitFor();
  await expect.poll(async () => (await site.halo.call('GET', '/api/look', { cookie: me.cookie })).body.look?.design).toBe('lotus');
});

test.concurrent('the demo can try looks, customers never see them, and leaving the demo clears them', async ({ expect }) => {
  const page = await site.open('/', { at: NOW });
  const original = await pageColor(page);
  await page.getByRole('button', { name: 'Try demo' }).click();
  const dialog = await openLooks(page);
  await pick(dialog, 'Plum');
  await pick(dialog, 'Rose');
  await art(page).waitFor();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Booking page' }).click();
  await expect.poll(() => pageColor(page)).toBe(original);
  expect(await art(page).count()).toBe(0);
  await page.reload();
  await page.getByRole('button', { name: 'Try demo' }).click();
  await pick(await openLooks(page), 'Rose');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Exit demo' }).click();
  await art(page).waitFor({ state: 'detached' });
});

const tilt = (page: Page) => page.getByTestId('wallpaper').locator('div').evaluate((e) => getComputedStyle(e).transform);
/** Where the wallpaper comes to rest. It must, or it would use battery all day. */
const rested = async (page: Page) => {
  for (let last = '', i = 0; i < 40; i++) { const at = await tilt(page); if (at === last) return at; last = at; await page.waitForTimeout(250); }
  throw new Error('the wallpaper never stopped moving');
};
const withDragon = async (o: { phone?: boolean; reducedMotion?: boolean }) => {
  const me = await site.newOwner(day);
  await site.halo.call('PUT', '/api/look', { cookie: me.cookie, body: { color: '#0b1a33', design: 'dragon' } });
  const page = await site.open('/', o);
  await site.signIn(page, me.email);
  await art(page).waitFor();
  return page;
};

test.concurrent('the wallpaper turns towards the mouse, then rests, and buttons on it still work', async ({ expect }) => {
  const page = await withDragon({});
  const start = await rested(page);
  await page.mouse.move(300, 200);
  await expect.poll(() => tilt(page)).not.toBe(start);
  const left = await rested(page);
  await page.mouse.move(1200, 800);
  await expect.poll(() => tilt(page)).not.toBe(left);
  expect(await rested(page)).not.toBe(left);
  await goTo(page, 'Calendar');
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  expect(await page.getByRole('button', { name: 'Week', exact: true }).getAttribute('aria-pressed')).toBe('true');
});

test.concurrent('on a phone it follows a finger and scrolling', async ({ expect }) => {
  const page = await withDragon({ phone: true });
  const finger = (type: string, x: number) => page.evaluate(([t, x]) => { document.body.dispatchEvent(new PointerEvent(t as string, { pointerType: 'touch', clientX: x as number, clientY: 300, bubbles: true })); }, [type, x]);
  await goTo(page, 'Settings');
  await finger('pointerup', 0); // The click above came from a mouse
  const rest = await rested(page);
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => tilt(page)).not.toBe(rest);
  const scrolled = await rested(page);
  await finger('pointerdown', 20);
  await expect.poll(() => tilt(page)).not.toBe(scrolled);
  await finger('pointerup', 20);
  await expect.poll(() => tilt(page), { timeout: 6000 }).toBe(scrolled);
});

test.concurrent('it keeps still for people who asked for less motion', async ({ expect }) => {
  const page = await withDragon({ reducedMotion: true });
  const before = await tilt(page);
  await page.mouse.move(1200, 800);
  await page.evaluate(() => window.scrollTo(0, 300));
  await page.waitForTimeout(500);
  expect(await tilt(page)).toBe(before);
});

test.concurrent('any colour can be chosen, and the original look is one tap away', async ({ expect }) => {
  const me = await site.newOwner(day);
  const page = await site.open('/', { phone: true, at: NOW });
  await site.signIn(page, me.email);
  const dialog = await openLooks(page);
  const original = await pageColor(page);
  await dialog.getByLabel('Your own color').fill('#0e3d2b');
  await expect.poll(() => pageColor(page)).toBe('#0e3d2b');
  await dialog.getByRole('button', { name: "Use Halo's own look" }).click();
  await expect.poll(() => pageColor(page)).toBe(original);
});

for (const [name, color, design, phone] of [['dark', 'Midnight', 'Dragon', true], ['light', 'Cream', 'Cherry blossom', true], ['dark on a computer', 'Forest', 'Celtic cross', false], ['light on a computer', 'Sky', 'Whale', false]] as const) {
  test.concurrent(`screens stay readable with a ${name} look`, async ({ expect }) => {
    const me = await site.newOwner(day);
    const page = await site.open('/', { phone, at: NOW });
    await site.signIn(page, me.email);
    const check = async (where: string, only = 'html') => {
      await page.clock.runFor(1000);
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => null))));
      const { violations } = await new AxeBuilder({ page: page as never }).include(only).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect({ where, found: violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`), wide: await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) }).toEqual({ where, found: [], wide: 0 });
    };
    const dialog = await openLooks(page);
    await pick(dialog, color);
    await pick(dialog, design);
    await art(page).waitFor();
    await check('the picker', 'dialog');
    await dialog.getByRole('button', { name: 'Close' }).click();
    for (const screen of ['Today', 'Calendar']) { await goTo(page, screen); await page.getByRole('button', { name: /^Emily Park/ }).first().waitFor(); await check(screen); }
  }, 60_000);
}

for (const color of ['#ffffff', '#fbf3e0', '#fde6ea', '#0c2a1d', '#5b2a86']) {
  test.concurrent(`words can be read on every screen over ${color}`, async ({ expect }) => {
    const me = await site.newOwner({ ...day, clients: [{ id: 'a', name: 'Sarah Chen', email: 'sarah@example.com', phone: '555 0100', notes: ['Likes jazz'], preferences: 'Mornings', lastVisit: null }], expenses: [{ id: 'e', name: 'Strings', category: 'Supplies', amount: 20, date: '2027-01-04' }] });
    await site.halo.call('PUT', '/api/look', { cookie: me.cookie, body: { color, design: null } });
    const page = await site.open('/', { at: NOW });
    await site.signIn(page, me.email);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const mine = page;
    const faint: string[] = [];
    const check = async (where: string, page: Page = mine) => {
      await page.clock.runFor(2000);
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => null))));
      const { violations } = await new AxeBuilder({ page: page as never }).withRules(['color-contrast']).analyze();
      for (const n of violations.flatMap((v) => v.nodes)) faint.push(`${where}: ${n.any[0]?.data?.contrastRatio} ${n.any[0]?.data?.fgColor} on ${n.any[0]?.data?.bgColor} ${n.html.slice(0, 110)}`);
    };
    for (const screen of ['Today', 'Calendar', 'My Business', 'Settings', 'Clients']) { await goTo(page, screen); await check(screen); }
    await page.getByRole('button', { name: /add client/i }).first().click(); await check('Add client'); await page.reload();
    await goTo(page, 'Clients'); await page.getByText('View Profile').first().click(); await check('Client profile');
    await goTo(page, 'Settings'); await page.getByText('Edit Profile').click(); await check('Edit profile'); await page.reload();
    await goTo(page, 'Today'); await page.getByRole('button', { name: "Ask Halo's assistant" }).click(); await check('Assistant'); await page.reload();
    await page.getByRole('button', { name: 'Tutorial' }).click(); await check('Tutorial');

    const { owner } = await busyTeam(site);
    await site.halo.call('PUT', '/api/look', { cookie: owner.cookie, body: { color, design: null } });
    const desk = await site.open('/', { at: NOW });
    await site.signIn(desk, owner.email);
    for (const screen of ['My Business', 'Team']) { await goTo(desk, screen); if (screen === 'Team') await desk.getByText('Waiting to join').waitFor(); await check(screen, desk); }
    expect(faint).toEqual([]);
  }, 60_000);
}

test.concurrent('the artwork never gets bright or dark enough to hide the words on it', async ({ expect }) => {
  const page = await site.open('/', { at: NOW });
  const files = import.meta.glob('../assets/looks/*-{dark,light}.webp', { query: '?inline', import: 'default' }) as Record<string, () => Promise<string>>;
  expect(Object.keys(files)).toHaveLength(DESIGNS.length * 2);
  for (const [file, load] of Object.entries(files)) {
    const dark = file.includes('-dark');
    const beyond = await page.evaluate(async ({ src, dark, limit }) => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 400;
      const g = c.getContext('2d')!; g.fillStyle = dark ? '#000' : '#fff'; g.fillRect(0, 0, 400, 400); g.drawImage(img, 0, 0, 400, 400);
      const { data } = g.getImageData(0, 0, 400, 400);
      const line = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      let n = 0;
      for (let i = 0; i < data.length; i += 4) { const l = 0.2126 * line(data[i]) + 0.7152 * line(data[i + 1]) + 0.0722 * line(data[i + 2]); if (dark ? l > limit : l < limit) n++; }
      return n / 160000;
    }, { src: await load(), dark, limit: dark ? ART_LIMITS.darkest : ART_LIMITS.lightest });
    expect({ file, beyond: beyond < 0.0005 }).toEqual({ file, beyond: true });
  }
}, 60_000);

test('no page crashed along the way', () => { expect(site.problems).toEqual([]); });
