/** The whole journey in real browsers: the owner on a computer and the customer on a separate phone. */
import { afterAll, beforeAll, expect, test } from 'vitest';
import { longDate } from '../constants';
import { goTo, startSite, type Site } from './support/browser';
import type { Halo } from './support/halo';

const day = (ahead: number) => { const d = new Date(); d.setDate(d.getDate() + ahead); return d.toLocaleDateString('en-CA'); };
const today = day(0);
let site: Site;
let halo: Halo;
const open = (path: string, phone = false) => site.open(path, { phone });
const newOwner = (over = {}) => site.newOwner(over);
const signIn: Site['signIn'] = (...a) => site.signIn(...a);
const saved = (cookie: string) => site.saved(cookie);

beforeAll(async () => { site = await startSite(); halo = site.halo; });
afterAll(() => site?.close());

const mailTo = (to: string) => halo.mail.filter((m) => m.to === to).at(-1)!;
const visit = (o: object) => ({ id: 'v', clientId: 'c', clientName: 'Jane Doe', serviceId: 'piano', date: today, time: '10:00', status: 'CONFIRMED', ...o });

test.concurrent('a customer books from the copied link and the owner sees it without reloading', async () => {
  const owner = await newOwner();
  const desk = await open('/');
  await signIn(desk, owner.email);
  await goTo(desk, 'Clients');
  await desk.getByRole('button', { name: 'Copy Booking Link' }).click();
  await desk.getByText('Copied', { exact: true }).waitFor();
  const link = await desk.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/book\/harmony-studio/);

  const phone = await open(new URL(link).pathname, true);
  await phone.getByRole('button', { name: /Piano Lesson/ }).click();
  const tomorrow = day(1);
  await phone.getByRole('button', { name: longDate(tomorrow) }).click();
  await phone.getByRole('button', { name: '10:00 AM' }).click();
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByLabel(/name/i).fill('Jane Doe');
  await phone.getByLabel(/email/i).fill('jane@example.com');
  await phone.getByRole('button', { name: /confirm booking/i }).click();
  await phone.getByRole('heading', { name: /you're booked, jane/i }).waitFor();

  // It appears for the owner without reloading the page.
  await goTo(desk, 'Today');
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
  await desk.getByRole('button', { name: /^complete/i }).click();
  await desk.getByText(/emailed.*jane doe|jane doe.*emailed/i).waitFor();

  const path = mailTo('rate-me@example.com').html.match(/\/rate\/[\w-]+/)![0];
  const phone = await open(path, true);
  await phone.getByText('Harmony Studio').first().waitFor();
  await phone.getByRole('radio', { name: '5 stars' }).check({ force: true });
  await phone.getByText('Excellent').waitFor();
  await phone.getByRole('button', { name: 'Send rating' }).click();
  await phone.getByRole('heading', { name: /thank you/i }).waitFor();
  expect((await saved(owner.cookie)).ratings).toMatchObject([{ businessRating: 5 }]);

  // 75 for the lesson plus a 20 tip, the same everywhere.
  await desk.getByText('$95').first().waitFor();
  await goTo(desk, 'My Business');
  await desk.getByText('$95.00').first().waitFor();
}, 60_000);

test.concurrent('completing one visit of a repeating appointment also asks for a rating', async () => {
  const owner = await newOwner({ clients: [{ id: 'c', name: 'Jane Doe', email: 'weekly@example.com', notes: [] }], appointments: [visit({ recurrence: { frequency: 'WEEKLY', interval: 1 } })] });
  const desk = await open('/');
  await signIn(desk, owner.email);
  await desk.getByRole('button', { name: /^complete/i }).click();
  await desk.getByText(/emailed.*jane doe|jane doe.*emailed/i).waitFor();
  expect(mailTo('weekly@example.com').html).toContain('/rate/');
}, 60_000);

test.concurrent('if loading fails, the owner sees an error and nothing is overwritten', async () => {
  const owner = await newOwner({ clients: [{ id: 'c', name: 'Precious Client', email: '', notes: [] }] });
  const desk = await open('/');
  await desk.route('**/api/load*', (r) => r.fulfill({ status: 500, body: '{}' }));
  let saves = 0;
  desk.on('request', (r) => { if (r.url().includes('/api/save')) saves++; });
  await desk.getByRole('button', { name: 'Sign in' }).click();
  await desk.getByPlaceholder('name@example.com').fill(owner.email);
  await desk.getByPlaceholder('••••••••').fill('correct horse');
  await desk.locator('form').getByRole('button', { name: 'Sign in' }).click();
  await desk.getByText(/couldn.t load your data/i).waitFor();
  await desk.waitForTimeout(2500);
  expect(saves).toBe(0);
  expect((await saved(owner.cookie)).clients).toHaveLength(1);
  await desk.unroute('**/api/load*');
  await desk.getByRole('button', { name: /try again/i }).click();
  await goTo(desk, 'Clients');
  await desk.getByText('Precious Client').waitFor();
}, 60_000);

test.concurrent('a new owner can sign up and their business is saved', async ({ expect }) => {
  const desk = await open('/');
  const email = `new-${Date.now()}@example.com`;
  await desk.getByRole('button', { name: 'Sign in' }).click();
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
  await desk.getByRole('button', { name: 'Sign in' }).click();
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

test.concurrent('if someone else takes the time first, the customer is shown what is left', async () => {
  const owner = await newOwner();
  const { body: { slug } } = await halo.call('POST', '/api/booking-link', { cookie: owner.cookie });
  const phone = await open(`/book/${slug}`, true);
  await phone.getByRole('button', { name: /Piano Lesson/ }).click();
  await phone.getByRole('button', { name: longDate(day(1)) }).click();
  await phone.getByRole('button', { name: '10:00 AM' }).click();
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByLabel('Name').fill('Late Larry');
  await phone.getByLabel('Email').fill('late@example.com');
  const first = await halo.call('POST', `/api/public/book/${slug}`, { body: { serviceId: 'piano', date: day(1), time: '10:00', people: [{ name: 'Early Bird', email: 'early@example.com' }] } });
  expect(first.status).toBe(201);
  await phone.getByRole('button', { name: 'Confirm booking' }).click();
  await phone.getByRole('alert').getByText(/just taken/i).waitFor();
  await phone.getByRole('button', { name: '11:00 AM' }).click();
  expect(await phone.getByRole('button', { name: '10:00 AM' }).count()).toBe(0);
  await phone.getByRole('button', { name: 'Continue' }).click();
  expect(await phone.getByLabel('Name').inputValue()).toBe('Late Larry'); // Nothing to type again
  await phone.getByRole('button', { name: 'Confirm booking' }).click();
  await phone.getByRole('heading', { name: /you're booked/i }).waitFor();
  expect((await saved(owner.cookie)).appointments.map((a: any) => a.time).sort()).toEqual(['10:00', '11:00']);
}, 60_000);

test.concurrent('a group can be booked and priced per person', async () => {
  const owner = await newOwner();
  const { body: { slug } } = await halo.call('POST', '/api/booking-link', { cookie: owner.cookie });
  const phone = await open(`/book/${slug}`, true);
  await phone.getByRole('button', { name: /Group Workshop/ }).click();
  await phone.getByRole('button', { name: longDate(day(1)) }).click();
  await phone.getByRole('button', { name: '10:00 AM' }).click();
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByLabel('Name').fill('Jane Doe');
  await phone.getByLabel('Email').fill('jane@example.com');
  await phone.getByRole('button', { name: 'Add another person' }).click();
  await phone.getByLabel('Name').nth(1).fill('Bo');
  await phone.getByText('$80').waitFor(); // 2 x $40
  await phone.getByRole('button', { name: 'Confirm booking' }).click();
  await phone.getByRole('heading', { name: /you're booked/i }).waitFor();
  expect((await saved(owner.cookie)).appointments[0]).toMatchObject({ clientNames: ['Jane Doe', 'Bo'], numberOfPeople: 2 });
}, 60_000);

test.concurrent('the owner can add, edit, cancel and remove a visit from the calendar on a phone', async ({ expect }) => {
  const owner = await newOwner();
  const phone = await open('/', true);
  await signIn(phone, owner.email);
  await goTo(phone, 'Calendar');
  const stored = () => saved(owner.cookie).then((d) => d.appointments);
  // Choosing a day shows that day. Only "Add" opens the form.
  await phone.getByRole('button', { name: new RegExp(`^${longDate(today)}(,|$)`) }).click();
  expect(await phone.getByRole('dialog').count()).toBe(0);
  await phone.getByRole('button', { name: 'Add', exact: true }).click();
  const form = phone.getByRole('dialog');
  await form.getByRole('button', { name: 'Save' }).click();
  await form.getByRole('alert').getByText("Enter the client's name.").waitFor();
  await form.getByLabel('Client name').fill('Walk-in Wendy');
  await form.getByLabel('Time', { exact: true }).fill('15:30');
  await form.getByRole('button', { name: 'Save' }).click();
  await phone.getByText('Walk-in Wendy').waitFor();
  await expect.poll(stored, { timeout: 8000 }).toMatchObject([{ clientName: 'Walk-in Wendy', time: '15:30', date: today, status: 'CONFIRMED' }]);

  const menu = (item: string) => phone.getByRole('button', { name: 'Options for Walk-in Wendy' }).click().then(() => phone.getByRole('menuitem', { name: item }).click());
  await menu('Edit');
  await phone.getByRole('dialog').getByLabel('Time', { exact: true }).fill('16:00');
  await phone.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect.poll(stored, { timeout: 8000 }).toMatchObject([{ time: '16:00' }]);

  await menu('Cancel visit');
  await phone.getByRole('dialog').getByRole('button', { name: 'Cancel visit' }).click();
  await expect.poll(stored, { timeout: 8000 }).toMatchObject([{ status: 'CANCELLED' }]);
  await menu('Remove');
  await phone.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect.poll(stored, { timeout: 8000 }).toEqual([]);
}, 60_000);

test.concurrent('cancelling one repeat keeps the others, and editing a repeat keeps its history', async ({ expect }) => {
  const owner = await newOwner({ appointments: [visit({ date: day(-7), recurrence: { frequency: 'WEEKLY', interval: 1 } })] });
  const desk = await open('/');
  await signIn(desk, owner.email);
  const choose = (item: string) => desk.getByRole('button', { name: 'Options for Jane Doe' }).first().click().then(() => desk.getByRole('menuitem', { name: item }).click());
  await choose('Edit');
  await desk.getByRole('dialog').getByLabel('Time', { exact: true }).fill('10:30');
  await desk.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await saved(owner.cookie)).appointments, { timeout: 8000 }).toMatchObject([{ time: '10:30', date: day(-7) }]);
  await choose('Cancel visit');
  await desk.getByRole('dialog').getByRole('button', { name: 'Cancel visit' }).click();
  await expect.poll(async () => (await saved(owner.cookie)).appointments.map((a: any) => `${a.date} ${a.status} ${!!a.recurrence}`), { timeout: 8000 })
    .toEqual([`${day(-7)} CONFIRMED true`, `${today} CANCELLED false`]);
}, 60_000);

test('no page crashed along the way', () => { expect(site.problems).toEqual([]); });
