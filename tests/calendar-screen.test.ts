/** Calendar links in real browsers, for the owner and for a customer. */
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, test } from 'vitest';
import { goTo, startSite, type Site } from './support/browser';
import { calendar, event, internet } from './support/calendars';

const NOW = new Date('2027-01-05T10:20:00');
const DAY = '2027-01-06';
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const stamp = (time: string) => `${new Date(`${DAY}T${time}:00`).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
const web = internet({});
let site: Site;
beforeAll(async () => { site = await startSite({ fetch: web.fetch }); site.halo.setNow(NOW.toISOString()); });
afterAll(() => site?.close());

const appointment = (id: string, clientName: string, time: string, o: object = {}) => ({ id, clientId: id, clientName, serviceId: 'piano', date: '2027-01-05', time, status: 'CONFIRMED', ...o });
const owner = (appointments: object[] = []) => site.newOwner({ appointments }, { timezone, workingHours: { start: '09:00', end: '18:00' } });
const open = async (address: string, o: object = {}) => { const page = await site.open('/', { at: NOW, ...o }); await site.signIn(page, address); return page; };
const settings = (page: Page) => page.getByRole('region', { name: 'Your calendar' });
/** A calendar of its own for each test, busy on Wednesday from 1:00 PM to 2:30 PM. */
const busyCalendar = (name: string) => {
  const link = `https://calendar.google.com/calendar/ical/${name}/private-abc/basic.ics`;
  web.pages[link] = calendar(event('UID:1', `DTSTART:${stamp('13:00')}`, `DTEND:${stamp('14:30')}`, 'SUMMARY:Dentist', 'TRANSP:OPAQUE'));
  return link;
};

test.concurrent('an owner blocks their busy times, and a customer sees them as taken', async ({ expect }) => {
  const o = await owner();
  const link = busyCalendar('busy');
  const page = await open(o.email);
  await goTo(page, 'Settings');
  await settings(page).getByRole('button', { name: 'Connect' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Google', exact: true }).click();
  await sheet.getByText('Secret address in iCal format').waitFor();
  await sheet.getByLabel('Calendar link').fill('https://calendar.google.com/calendar/embed?src=me');
  await sheet.getByRole('button', { name: 'Connect' }).click();
  await sheet.getByRole('alert').getByText('Secret address in iCal format').waitFor();
  await sheet.getByLabel('Calendar link').fill(link);
  await sheet.getByRole('button', { name: 'Connect' }).click();
  await sheet.getByText('1 busy time in the next 14 days').waitFor();
  await sheet.getByText('Wed, Jan 6, 1:00 PM to 2:30 PM').waitFor();
  expect(await sheet.textContent()).not.toMatch(/Dentist/);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await settings(page).getByRole('button', { name: /Google calendar 1 busy time/ }).waitFor();

  const { body: { slug } } = await site.halo.call('POST', '/api/booking-link', { cookie: o.cookie });
  const phone = await site.open(`/book/${slug}`, { phone: true, at: NOW });
  await phone.getByRole('button', { name: /Piano Lesson/ }).click();
  await phone.getByRole('button', { name: 'Wednesday, January 6' }).click();
  await phone.getByRole('button', { name: '12:00 PM' }).waitFor();
  const offered = await phone.getByRole('group', { name: /^Times on/ }).getByRole('button').allTextContents();
  expect(offered).toContain('2:30 PM');
  for (const time of ['12:30 PM', '1:00 PM', '1:30 PM', '2:00 PM']) expect(offered).not.toContain(time);
  expect(await phone.textContent('body')).not.toMatch(/Dentist|busy/i);

  // Disconnecting frees them
  await settings(page).getByRole('button', { name: /Google calendar/ }).click();
  await sheet.getByRole('button', { name: 'Disconnect' }).click();
  await expect.poll(() => settings(page).getByRole('button', { name: /Google calendar/ }).count()).toBe(0);
  await phone.reload();
  await phone.getByRole('button', { name: /Piano Lesson/ }).click();
  await phone.getByRole('button', { name: 'Wednesday, January 6' }).click();
  await phone.getByRole('button', { name: '1:00 PM' }).waitFor();
}, 60_000);

test.concurrent('an owner gets, replaces and turns off their private link', async ({ expect }) => {
  const o = await owner([appointment('a', 'Jane Doe', '14:00')]);
  const page = await open(o.email, { phone: true });
  await goTo(page, 'Settings');
  await settings(page).getByRole('button', { name: 'Get my link' }).click();
  const sheet = page.getByRole('dialog');
  const first = await sheet.getByLabel('Your private link').inputValue();
  expect(await (await fetch(first)).text()).toMatch(/Jane Doe/);
  await sheet.getByRole('button', { name: 'Apple', exact: true }).click();
  expect(await sheet.getByRole('link', { name: 'Open in Apple Calendar' }).getAttribute('href')).toBe(first.replace('http:', 'webcal:'));
  await sheet.getByRole('button', { name: 'Google', exact: true }).click();
  await sheet.getByText('From URL').waitFor();
  await sheet.getByRole('button', { name: 'Copy' }).click();
  await sheet.getByRole('button', { name: 'Copied' }).waitFor();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(first);

  await sheet.getByRole('button', { name: 'Replace link' }).click();
  await sheet.getByRole('button', { name: 'Keep it' }).click();
  expect(await sheet.getByLabel('Your private link').inputValue()).toBe(first);
  await sheet.getByRole('button', { name: 'Replace link' }).click();
  await sheet.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect.poll(() => sheet.getByLabel('Your private link').inputValue()).not.toBe(first);
  expect((await fetch(first)).status).toBe(404);
  await sheet.getByRole('button', { name: 'Turn off' }).click();
  await sheet.getByRole('button', { name: 'Turn off' }).click();
  await settings(page).getByRole('button', { name: 'Get my link' }).waitFor();
}, 60_000);

test.concurrent('a customer adds the visit they booked to their calendar', async ({ expect }) => {
  const o = await owner();
  const { body: { slug } } = await site.halo.call('POST', '/api/booking-link', { cookie: o.cookie });
  const page = await site.open(`/book/${slug}`, { phone: true, at: NOW });
  await page.getByRole('button', { name: /Piano Lesson/ }).click();
  await page.getByRole('button', { name: 'Wednesday, January 6' }).click();
  await page.getByRole('button', { name: '9:00 AM' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Name').fill('Jane Doe');
  await page.getByLabel('Email').fill('jane@example.com');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  const google = new URL((await page.getByRole('link', { name: 'Google Calendar' }).getAttribute('href'))!);
  expect(google.searchParams.get('text')).toBe('Piano Lesson at Harmony Studio');
  expect(google.searchParams.get('dates')).toBe(`${stamp('09:00')}/${stamp('10:00')}`);
  const file = await fetch(new URL((await page.getByRole('link', { name: 'Apple or Outlook' }).getAttribute('href'))!, page.url()));
  expect(file.headers.get('content-type')).toMatch(/^text\/calendar/);
  expect(await file.text()).toMatch(new RegExp(`DTSTART:${stamp('09:00')}`));
}, 60_000);

test.concurrent('the owner adds one appointment to their calendar right after making it', async ({ expect }) => {
  const o = await owner([appointment('a', 'Jane Doe', '14:00')]);
  const page = await open(o.email);
  await page.getByRole('button', { name: 'Options for Jane Doe' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('dialog').getByLabel('Client name').fill('Bo Diaz');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Options for Bo Diaz' }).click();
  await page.getByRole('menuitem', { name: 'Add to Google, Apple or Outlook' }).click();
  const file = page.getByRole('dialog').getByRole('link', { name: 'Apple or Outlook' });
  await expect.poll(() => file.getAttribute('href')).toMatch(/^\/api\//);
  const text = await page.evaluate(async (href) => (await fetch(href)).text(), (await file.getAttribute('href'))!);
  expect(text).toMatch(/Bo Diaz\\, Piano Lesson/);
}, 60_000);

test.concurrent("Today says so when a calendar hasn't been readable for a day", async ({ expect }) => {
  const o = await owner();
  const link = busyCalendar('broken');
  const { body } = await site.halo.call('POST', '/api/calendar/sources', { cookie: o.cookie, body: { link, timezone } });
  expect(body.sources).toHaveLength(1);
  const row = `${site.halo.db.url}/rest/v1/calendar_sources?id=eq.${body.sources[0].id}`;
  await fetch(row, { method: 'PATCH', headers: { apikey: site.halo.db.serviceKey, 'content-type': 'application/json' }, body: JSON.stringify({ failing_since: '2027-01-01T00:00:00Z' }) });
  const page = await open(o.email, { phone: true });
  await page.getByText("Halo can't read your Google calendar").waitFor();
  await page.getByRole('button', { name: 'See why' }).click();
  await settings(page).getByRole('button', { name: /Google calendar Couldn't be read/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Check now' }).click();
  await page.getByRole('dialog').getByText(/^Last read/).waitFor();
  await page.keyboard.press('Escape');
  await goTo(page, 'Today');
  await expect.poll(() => page.getByText("Halo can't read your Google calendar").count()).toBe(0);
}, 60_000);

test.concurrent('the demo shows it all, and saves nothing', async ({ expect }) => {
  const page = await site.open('/', { phone: true, at: NOW });
  const sent: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/calendar')) sent.push(r.url()); });
  await page.getByRole('button', { name: 'Try demo' }).click();
  await goTo(page, 'Settings');
  await settings(page).getByRole('button', { name: /Google calendar 2 busy times/ }).click();
  await page.getByRole('dialog').getByText('Wed, Jan 6, 12:00 PM to 1:30 PM').waitFor();
  await page.keyboard.press('Escape');
  await settings(page).getByRole('button', { name: 'Get my link' }).click();
  await page.getByRole('dialog').getByLabel('Your private link').waitFor();
  await page.keyboard.press('Escape');
  await settings(page).getByRole('button', { name: 'Connect' }).click();
  await page.getByRole('dialog').getByLabel('Calendar link').fill(busyCalendar('demo'));
  await page.getByRole('dialog').getByRole('button', { name: 'Connect' }).click();
  await page.getByText('This is the demo').waitFor();
  expect(sent).toEqual([]);
}, 60_000);

test('no page crashed', ({ expect }) => { expect(site.problems).toEqual([]); });
