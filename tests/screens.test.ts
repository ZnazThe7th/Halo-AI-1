/** Every screen in the journey, on a phone and a computer, held to the same rules for reading and tapping. */
import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { goTo, startSite, type Site } from './support/browser';
import { internet, OUTLOOK, OUTLOOK_LINK } from './support/calendars';
import { assistantFor } from './support/ai';
import { busyTeam } from './support/team';

const NOW = new Date('2027-01-05T10:20:00'); // A Tuesday morning
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const ai = assistantFor({
  'move Emily to 2': [{ action: 'moveAppointment', input: { who: 'Emily', toTime: '14:00' } }],
  'cancel Bartholomew': [{ action: 'cancelAppointment', input: { who: 'Bartholomew' } }],
});
let site: Site;
beforeAll(async () => { site = await startSite({ fetch: internet({ [OUTLOOK_LINK]: OUTLOOK }).fetch, complete: ai.complete }); site.halo.setNow(NOW.toISOString()); });
afterAll(() => site?.close());

const visit = (id: string, clientName: string, time: string, o: object = {}) => ({ id, clientId: id, clientName, serviceId: 'piano', date: '2027-01-05', time, status: 'CONFIRMED', ...o });
const busyDay = () => [
  visit('a', 'Sarah Chen', '09:00'), visit('b', 'Emily Park', '11:00'), visit('m', 'Staff sync-up', '13:00', { serviceId: 'EVENT', eventType: 'MEETING', notes: 'Bring the plan' }),
  visit('c', 'Bartholomew Featherstonehaugh-Cholmondeley', '14:00', { status: 'PENDING' }), visit('x', 'Lunch', '12:00', { status: 'BLOCKED', serviceId: 'BLOCK' }),
  visit('d', 'Done Dana', '08:00', { status: 'COMPLETED' }), visit('e', 'Cancelled Carl', '16:00', { status: 'CANCELLED' }),
  visit('p', 'Past Pat', '10:00', { date: '2027-01-04' }), visit('w', 'Weekly Wes', '14:00', { date: '2026-12-30', recurrence: { frequency: 'WEEKLY', interval: 1 } }),
];

/**
 * `only` limits the accessibility check to one part, such as an open menu that blocks everything behind it.
 * `within` limits every check, for new parts of the older screens.
 */
async function check(page: Page, name: string, only = 'html', within?: string) {
  await page.clock.runFor(1000);
  // Colours are only right once movement has finished
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => null))));
  const axe = await new AxeBuilder({ page: page as never }).include(only).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  const found = await page.evaluate((part) => {
    const seen = (e: Element) => { const r = e.getBoundingClientRect(); return e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && r.width > 1 && r.height > 1; };
    const scope = document.querySelector('dialog[open]') ?? document.querySelector(part ?? 'body')!;
    const words = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    const small: string[] = [];
    while (words.nextNode()) {
      const e = words.currentNode.parentElement!;
      if (words.currentNode.textContent!.trim() && seen(e) && parseFloat(getComputedStyle(e).fontSize) < 12) small.push(words.currentNode.textContent!.trim());
    }
    const tiny = [...scope.querySelectorAll('button,a,select,textarea,input:not([type=radio]):not([type=checkbox])')].filter(seen)
      .map((e) => { const r = e.getBoundingClientRect(); return { what: e.getAttribute('aria-label') || e.textContent, w: Math.round(r.width), h: Math.round(r.height) }; })
      .filter((t) => t.h < 44 || t.w < 44);
    const zooms = [...scope.querySelectorAll('input:not([type=radio]):not([type=checkbox]),select,textarea')].filter((e) => seen(e) && parseFloat(getComputedStyle(e).fontSize) < 16).length;
    return { small, tiny, zooms, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth) };
  }, within);
  expect({ name, axe: axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`), ...found })
    .toEqual({ name, axe: [], small: [], tiny: [], zooms: 0, overflow: 0 });
}

for (const phone of [true, false]) {
  const where = phone ? 'phone' : 'computer';

  test.concurrent(`booking on a ${where}`, async () => {
    const owner = await site.newOwner({ appointments: busyDay() }, { timezone, workingHours: { start: '09:00', end: '18:00' } });
    const { body: { slug } } = await site.halo.call('POST', '/api/booking-link', { cookie: owner.cookie });
    const page = await site.open(`/book/${slug}`, { phone, at: NOW });
    await page.getByRole('heading', { name: 'Harmony Studio' }).waitFor();
    await check(page, 'choose a service');
    await page.getByRole('button', { name: /Group Workshop/ }).click();
    await page.getByRole('button', { name: 'Wednesday, January 6' }).click();
    await page.getByRole('button', { name: '9:00 AM' }).click();
    await page.getByText('Wed, Jan 6').waitFor();
    await check(page, 'choose a time');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Add another person' }).click();
    await check(page, 'your details');
    await page.getByLabel('Name').first().fill('Jane Doe');
    await page.getByLabel('Email').first().fill('jane@example.com');
    await page.getByLabel('Name').nth(1).fill('Bo');
    await page.getByRole('button', { name: 'Confirm booking' }).click();
    await page.getByRole('heading', { name: /you're booked/i }).waitFor();
    await check(page, 'booked');
  }, 60_000);

  test.concurrent(`calendar links on a ${where}`, async () => {
    const owner = await site.newOwner({ appointments: busyDay() }, { timezone });
    const page = await site.open('/', { phone, at: NOW });
    await site.signIn(page, owner.email);
    await goTo(page, 'Settings');
    const part = page.getByRole('region', { name: 'Your calendar' });
    await part.getByRole('button', { name: 'Connect' }).click();
    const sheet = page.getByRole('dialog');
    for (const company of ['Google', 'Apple', 'Outlook']) { await sheet.getByRole('button', { name: company, exact: true }).click(); await check(page, `connect ${company}`, 'dialog'); }
    await sheet.getByLabel('Calendar link').fill('https://example.com');
    await sheet.getByRole('button', { name: 'Connect' }).click();
    await sheet.getByRole('alert').waitFor();
    await check(page, 'a wrong link', 'dialog');
    await sheet.getByLabel('Calendar link').fill(OUTLOOK_LINK);
    await sheet.getByRole('button', { name: 'Connect' }).click();
    await sheet.getByRole('button', { name: 'Done' }).waitFor();
    await check(page, 'connected', 'dialog');
    await sheet.getByRole('button', { name: 'Done' }).click();
    await part.getByRole('button', { name: /Outlook calendar/ }).click();
    await check(page, 'one calendar', 'dialog');
    await page.keyboard.press('Escape');
    await part.getByRole('button', { name: 'Get my link' }).click();
    for (const company of ['Google', 'Apple', 'Outlook']) { await sheet.getByRole('button', { name: company, exact: true }).click(); await check(page, `Halo in ${company}`, 'dialog'); }
    await sheet.getByRole('button', { name: 'Replace link' }).click();
    await check(page, 'replace the link', 'dialog');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await check(page, 'calendar links in Settings', '#calendar-links', '#calendar-links');
    await goTo(page, 'Today');
    await page.getByRole('button', { name: 'Options for Emily Park' }).click();
    await page.getByRole('menuitem', { name: 'Add to Google, Apple or Outlook' }).click();
    await check(page, 'add one appointment', 'dialog');
  }, 60_000);

  test.concurrent(`rating on a ${where}`, async () => {
    const owner = await site.newOwner({ appointments: [visit('r', 'Jane', '09:00', { status: 'COMPLETED' })] }, { timezone, staff: [{ id: 's', name: 'Sam' }] });
    const { body: { path } } = await site.halo.call('POST', '/api/appointments/r/rating-request', { cookie: owner.cookie });
    const page = await site.open(path, { phone, at: NOW });
    await page.getByRole('heading', { name: /how was your piano lesson/i }).waitFor();
    await page.locator('label', { has: page.getByRole('radio', { name: '4 stars' }) }).click();
    await page.getByText('Very good').waitFor();
    await page.getByLabel(/who looked after you/i).selectOption('Sam');
    await check(page, 'rate the visit');
  }, 60_000);

  for (const themePreference of ['dark', 'light']) {
    test.concurrent(`the owner's day and calendar on a ${where}, ${themePreference}`, async () => {
      const owner = await site.newOwner({ appointments: busyDay() }, { timezone, themePreference, workingHours: { start: '09:00', end: '18:00' } });
      const page = await site.open('/', { phone, at: NOW });
      await site.signIn(page, owner.email);
      await page.getByText('In 40 minutes').waitFor();
      await page.getByText('Free until 11:00').waitFor();
      await check(page, 'today');
      await page.getByRole('button', { name: 'Options for Emily Park' }).click();
      await page.getByRole('menuitem', { name: 'Edit' }).waitFor();
      await check(page, 'menu', '[role=menu]');
      await page.getByRole('menuitem', { name: 'Edit' }).click();
      await page.getByRole('dialog').waitFor();
      await check(page, 'edit');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Past', exact: true }).click();
      await page.getByText('Past Pat').waitFor();
      await check(page, 'past');
      await goTo(page, 'Calendar');
      await page.getByRole('heading', { name: 'January 2027' }).waitFor();
      await check(page, 'month');
      await page.getByRole('button', { name: /^Staff sync-up/ }).click();
      await page.getByRole('dialog').getByText('Bring the plan').waitFor();
      await check(page, 'details');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Week', exact: true }).click();
      await check(page, 'week');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await page.getByRole('dialog').getByLabel('Repeats').check();
      await check(page, 'add');
    }, 60_000);

    test.concurrent(`the task clock on a ${where}, ${themePreference}`, async () => {
      const at = (time: string) => new Date(`2027-01-05T${time}:00`).toISOString();
      const done = (id: string, task: string, start: string, finish?: string) => ({ id, taskTypeId: id, task, rate: 612.5, client: 'Featherstonehaugh-Cholmondeley against Worcestershire', date: '2027-01-05', startedAt: at(start), finishedAt: finish && at(finish) });
      const owner = await site.newOwner(
        { appointments: busyDay(), timeEntries: [done('1', 'Email', '08:00', '08:50'), done('2', 'Reading through the disclosure bundle', '09:00', '09:10'), done('3', 'Call', '09:20', '09:25'), done('4', 'Filing', '09:30', '09:31'), done('5', 'Drafting correspondence', '09:40')] },
        { timezone, themePreference, taskTypes: [{ id: '1', name: 'Email', rate: 600 }, { id: '2', name: 'Reading through the disclosure bundle', rate: 1250.5 }] });
      const page = await site.open('/', { phone, at: NOW });
      await site.signIn(page, owner.email);
      const clock = page.getByRole('region', { name: 'Task clock' });
      await clock.getByText('so far').waitFor();
      await clock.getByRole('button', { name: 'Show all 4' }).click();
      await check(page, 'running');
      await clock.getByRole('button', { name: 'Switch task' }).click();
      await page.getByRole('dialog').locator('label', { has: page.getByRole('radio', { name: 'New task' }) }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Start', exact: true }).click();
      await page.getByRole('alert').waitFor();
      await check(page, 'start a task');
      await page.keyboard.press('Escape');
      await clock.getByRole('button', { name: /^Email/ }).click();
      await check(page, 'edit a task');
      await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
      await check(page, 'delete a task');
      await page.keyboard.press('Escape');
      await clock.getByRole('button', { name: 'Finish Drafting correspondence' }).click();
      await clock.getByRole('button', { name: 'Start task' }).waitFor();
      await check(page, 'not running');
      await page.clock.runFor(1500); // Saved, so a copy of today can be made
      await site.halo.call('POST', '/api/copies', { cookie: owner.cookie });
      await goTo(page, 'Settings');
      await page.locator('#daily-copies').getByRole('button').first().waitFor();
      await check(page, 'task rates', '#task-rates', '#task-rates');
      await check(page, 'daily copies', '#daily-copies', '#daily-copies');
      await page.locator('#daily-copies').getByRole('button').first().click();
      await check(page, 'restore');
      await page.keyboard.press('Escape');
      await page.locator('#task-rates').getByRole('button', { name: 'Edit Email' }).click();
      await check(page, 'edit a rate');
    }, 60_000);

    test.concurrent(`the owner's team on a ${where}, ${themePreference}`, async () => {
      const { owner } = await busyTeam(site, { themePreference });
      const page = await site.open('/', { phone, at: NOW });
      await site.signIn(page, owner.email);
      await goTo(page, 'Settings');
      await page.locator('#team').getByText('You own this team').waitFor();
      await check(page, 'team in settings', '#team', '#team');
      if (phone) { await goTo(page, 'Business'); await page.getByRole('button', { name: /^Featherstonehaugh/ }).click(); } else await goTo(page, 'Team');
      await page.getByText('Waiting to join').waitFor();
      await check(page, 'the month');
      const dialog = page.getByRole('dialog');
      await page.getByRole('button', { name: /^Bartholomew/ }).click();
      await dialog.getByText('Smith case').waitFor();
      await check(page, 'a person');
      await dialog.getByRole('button', { name: 'Remove from team' }).click();
      await dialog.getByRole('button', { name: 'Yes, remove' }).waitFor();
      await check(page, 'remove a person');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Invite someone' }).click();
      await dialog.getByRole('button', { name: 'Send email' }).click();
      await dialog.getByRole('alert').waitFor();
      await check(page, 'invite');
      await dialog.getByRole('button', { name: 'Get a link' }).click();
      await dialog.getByLabel('Invitation link').waitFor();
      await check(page, 'the link');
      await dialog.getByRole('button', { name: 'Done' }).click();
      await page.getByRole('button', { name: 'Close team' }).click();
      await check(page, 'close the team');
    }, 60_000);

    test.concurrent(`a member's team on a ${where}, ${themePreference}`, async () => {
      const { people, invitation } = await busyTeam(site, { themePreference });
      const page = await site.open('/', { phone, at: NOW });
      await site.signIn(page, people[1].email);
      const clock = page.getByRole('region', { name: 'Task clock' });
      await clock.getByRole('button', { name: 'Start task' }).click();
      await page.getByRole('dialog').getByRole('radio', { name: /^Reading/ }).waitFor({ state: 'attached' });
      await check(page, "start one of the team's tasks");
      await page.keyboard.press('Escape');
      await clock.getByRole('button', { name: /^Reading/ }).click();
      await page.getByRole('dialog').getByText('set by Featherstonehaugh').waitFor();
      await check(page, "edit one of the team's tasks");
      await page.keyboard.press('Escape');
      if (phone) { await goTo(page, 'Business'); await page.getByRole('button', { name: /^Featherstonehaugh/ }).click(); } else await goTo(page, 'Team');
      await page.getByText('3 people').waitFor();
      await check(page, 'totals');
      const guest = await site.open(invitation, { phone, at: NOW });
      await guest.getByRole('button', { name: 'Sign in or create an account' }).waitFor();
      await check(guest, 'the invitation');
    }, 60_000);
  }
}

for (const phone of [true, false]) {
  for (const themePreference of ['light', 'dark']) {
    test.concurrent(`the assistant on a ${phone ? 'phone' : 'computer'}, ${themePreference}`, async ({ expect }) => {
      const owner = await site.newOwner({ appointments: busyDay() }, { timezone, themePreference, workingHours: { start: '09:00', end: '18:00' } });
      const page = await site.open('/', { phone, at: NOW });
      await site.signIn(page, owner.email);
      await page.getByRole('button', { name: "Ask Halo's assistant" }).click();
      const chat = page.getByRole('dialog', { name: 'Ask Halo' });
      await chat.getByRole('button', { name: "What's my day like?" }).waitFor();
      await check(page, 'assistant, empty');
      const say = async (text: string) => { await chat.getByLabel('Ask or tell Halo something').fill(text); await page.keyboard.press('Enter'); };
      await say('move Emily to 2');
      await chat.getByText(/Clashes with Bartholomew/).waitFor();
      // The newest card is in full view, with its buttons
      const confirm = chat.getByRole('region', { name: 'Move appointment' }).getByRole('button', { name: 'Confirm' });
      await page.clock.runFor(1000);
      await expect.poll(() => confirm.evaluate((b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; })).toBe(true);
      await say('cancel Bartholomew');
      await chat.getByRole('region', { name: 'Cancel appointment' }).getByRole('button', { name: 'Leave as is' }).click();
      await say('always fail');
      await chat.getByRole('button', { name: 'Try again' }).waitFor();
      await check(page, 'assistant, in use');
      await chat.getByRole('button', { name: 'Close' }).click();
      await goTo(page, 'Settings');
      await page.getByRole('switch', { name: 'Hide client names from the AI' }).waitFor();
      await check(page, 'assistant setting', '#assistant', '#assistant');
    }, 60_000);
  }
}

test.concurrent('the phone menu works from every screen', async ({ expect }) => {
  const owner = await site.newOwner({ appointments: busyDay(), expenses: [{ id: 'x', name: 'Replacement piano strings', amount: 1234.56, category: 'Supplies', date: '2027-01-04' }] });
  const page = await site.open('/', { phone: true, at: NOW });
  await site.signIn(page, owner.email);
  for (const name of ['Clients', 'Calendar', 'Business', 'Settings', 'Today']) {
    const button = page.getByRole('navigation').getByRole('button', { name, exact: true });
    await button.click({ timeout: 3000 });
    await expect.poll(() => button.getAttribute('aria-current')).toBe('page');
    expect({ name, width: await page.evaluate(() => document.documentElement.scrollWidth) }).toEqual({ name, width: 390 });
  }
});

test.concurrent('with reduced motion, screens fade instead of moving', async ({ expect }) => {
  const owner = await site.newOwner();
  const { body: { slug } } = await site.halo.call('POST', '/api/booking-link', { cookie: owner.cookie });
  for (const [reducedMotion, animation] of [[false, 'step-in'], [true, 'fade-in']] as const) {
    const page = await site.open(`/book/${slug}`, { phone: true, at: NOW, reducedMotion });
    const moving = page.locator('.step-in').first();
    await moving.waitFor();
    expect(await moving.evaluate((e) => getComputedStyle(e).animationName)).toBe(animation);
  }
});

test('no page crashed along the way', () => { expect(site.problems).toEqual([]); });
