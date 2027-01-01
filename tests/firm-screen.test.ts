/** A shared firm in real browsers, from starting it to seeing the month. */
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, test } from 'vitest';
import { goTo, startSite, type Site } from './support/browser';

const NOW = new Date('2027-01-05T10:20:00');
let site: Site;
beforeAll(async () => { site = await startSite(); site.halo.setNow(NOW.toISOString()); });
afterAll(() => site?.close());

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const EMAIL = { id: 'email', name: 'Email', rate: 600 };
const at = (time: string) => new Date(`2027-01-05T${time}:00`).toISOString();
const done = (id: string, start: string, finish: string, o: object = {}) => ({ id, taskTypeId: 'email', task: 'Email', rate: 600, date: '2027-01-05', startedAt: at(start), finishedAt: at(finish), ...o });
const person = (ownerName: string, over: object = {}, profile: object = {}) => site.newOwner({ ...over }, { ownerName, timezone, ...profile });
const call = (cookie: string, method: string, path: string, body?: unknown) => site.halo.call(method, `/api/firm${path}`, { cookie, body });
/** A firm owned by Olive, with these people in it. Each has worked from 9:00 for this many minutes. */
const firm = async (...people: [string, number][]) => {
  const owner = await person('Olive', {}, { taskTypes: [EMAIL] });
  const id = (await call(owner.cookie, 'POST', '', { name: 'Smith & Co' })).body.firm.id as string;
  const all = [];
  for (const [name, minutes] of people) {
    const finish = `${String(9 + Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    const who = await person(name, { timeEntries: minutes ? [done(`${name}-1`, '09:00', finish, { firm: id, client: `${name}'s case` })] : [] });
    const { body } = await call(owner.cookie, 'POST', '/invites', {});
    await call(who.cookie, 'POST', '/join', { token: body.path.slice(6) });
    all.push(who);
  }
  return { owner, id, people: all };
};
const open = async (address: string, o: object = {}) => { const page = await site.open('/', { at: NOW, ...o }); await site.signIn(page, address); return page; };
const clock = (page: Page) => page.getByRole('region', { name: 'Task clock' });
const total = (page: Page, name: string) => page.locator('dl > div', { has: page.getByText(name, { exact: true }) }).locator('dd');

test.concurrent('an owner starts a firm, and someone joins from the link with a new account', async ({ expect }) => {
  const owner = await person('Olive', {}, { taskTypes: [EMAIL] });
  const desk = await open(owner.email);
  await goTo(desk, 'Settings');
  await desk.getByRole('button', { name: 'Start a firm' }).click();
  await desk.getByRole('dialog').getByLabel("Firm's name").fill('Smith & Co');
  await desk.getByRole('dialog').getByRole('button', { name: 'Start firm' }).click();
  await desk.getByRole('heading', { name: 'Smith & Co' }).waitFor();
  await desk.getByRole('button', { name: 'Invite someone' }).click();
  await desk.getByRole('dialog').getByRole('button', { name: 'Get a link' }).click();
  const link = await desk.getByRole('dialog').getByLabel('Invitation link').inputValue();
  expect(link).toMatch(/\/join\/[\w-]{43}$/);

  const phone = await site.open(new URL(link).pathname, { phone: true, at: NOW });
  const invitation = phone.getByRole('dialog', { name: 'Join Smith & Co' });
  await invitation.getByText('Olive will see').waitFor();
  await invitation.getByText('Anything you mark Personal').waitFor();
  await invitation.getByRole('button', { name: 'Sign in or create an account' }).click();
  await phone.getByRole('button', { name: /sign up|create/i }).first().click();
  await phone.getByPlaceholder(/name/i).first().fill('Sam Lee');
  for (const box of await phone.locator('form input').all()) {
    const type = await box.getAttribute('type');
    if (type === 'email') await box.fill(`sam-${Date.now()}@example.com`);
    else if (type === 'password') await box.fill('correct horse');
    else if (!await box.inputValue()) await box.fill('Sam Lee');
  }
  await phone.locator('form button[type=submit]').click();
  await invitation.getByRole('button', { name: 'Join', exact: true }).click();
  await phone.getByRole('heading', { name: 'Smith & Co', exact: true }).waitFor(); // Not the invitation's own "Join Smith & Co"
  expect(new URL(phone.url()).pathname).toBe('/');
  await phone.getByText('Totals appear once three people').waitFor();

  await desk.keyboard.press('Escape');
  await desk.reload();
  await goTo(desk, 'Firm');
  await desk.getByRole('button', { name: /^Sam Lee/ }).waitFor();
}, 60_000);

test.concurrent("a member clocks the firm's tasks at the firm's rate, and their own stay theirs", async ({ expect }) => {
  const { owner, id, people: [sam] } = await firm(['Sam', 0]);
  const phone = await open(sam.email, { phone: true });
  await clock(phone).getByRole('button', { name: 'Start task' }).click();
  const sheet = phone.getByRole('dialog');
  await sheet.getByRole('radio', { name: /^Email/ }).waitFor({ state: 'attached' });
  expect(await sheet.getByRole('radio', { name: 'New task' }).count()).toBe(0);
  await sheet.getByRole('button', { name: 'Personal' }).click();
  await sheet.getByLabel('Task name').waitFor(); // Their own list, which is empty
  await sheet.getByRole('button', { name: 'Firm' }).click();
  await sheet.getByRole('button', { name: 'Start', exact: true }).click();
  await clock(phone).getByText('$600/hour, Firm').waitFor();
  await expect.poll(async () => (await site.saved(sam.cookie)).timeEntries).toMatchObject([{ task: 'Email', rate: 600, firm: id }]);
  expect((await site.saved(sam.cookie)).businessProfile.taskTypes ?? []).toEqual([]);

  // The rate can't be edited. The times can.
  await clock(phone).getByRole('button', { name: 'Edit Email' }).click();
  expect(await sheet.getByLabel('Hourly rate').count()).toBe(0);
  await sheet.getByText('$600 an hour, set by Smith & Co').waitFor();
  await sheet.getByLabel('Start').fill('09:00');
  await sheet.getByLabel('Finish').fill('09:50');
  await sheet.getByText('50 min, $500').waitFor();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await call(owner.cookie, 'GET', '/month?month=2027-01')).body.totals.earned).toBe(500);

  // Making it personal takes it away from the firm.
  await clock(phone).getByRole('button', { name: /^Email/ }).click();
  await sheet.getByRole('button', { name: 'Personal' }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await call(owner.cookie, 'GET', '/month?month=2027-01')).body.totals.earned).toBe(0);
}, 60_000);

test.concurrent('work from before joining stays private until it is shared on purpose', async ({ expect }) => {
  const { owner, people: [sam] } = await firm(['Sam', 0]);
  const now = await site.saved(sam.cookie);
  await site.halo.call('POST', '/api/save', { cookie: sam.cookie, body: { ...now, timeEntries: [done('old', '08:00', '09:00', { taskTypeId: 'own', task: 'Email', rate: 5 })], expenses: [{ id: 'e', name: 'Parking', amount: 12, category: 'Other', date: '2027-01-05' }] } });
  const page = await open(sam.email);
  const row = clock(page).getByRole('button', { name: /^Email/ });
  await row.getByText('Not shared').waitFor();
  await row.click();
  const sheet = page.getByRole('dialog');
  expect(await sheet.getByRole('button', { name: 'Not shared' }).getAttribute('aria-pressed')).toBe('true');
  await sheet.getByRole('button', { name: 'Firm', exact: true }).click();
  await sheet.getByText('1 h, $600').waitFor();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await goTo(page, 'My Business');
  await page.getByLabel('Who Parking is for').selectOption('Firm');
  await expect.poll(async () => (await call(owner.cookie, 'GET', '/month?month=2027-01')).body.totals).toEqual({ minutes: 60, earned: 600, spent: 12 });
}, 60_000);

test.concurrent('the owner sees each person, and a member sees only totals', async ({ expect }) => {
  const { owner, people: [sam] } = await firm(['Sam', 50], ['Ann', 60], ['Bo', 10]);
  const desk = await open(owner.email);
  await goTo(desk, 'Firm');
  await desk.getByText('Only you see this part').waitFor();
  await expect.poll(() => total(desk, 'Brought in').textContent()).toBe('$1,200');
  expect(await total(desk, 'Hours').textContent()).toBe('2 h');
  await desk.getByRole('button', { name: /^Sam.*50 min.*\$500/ }).click();
  await desk.getByRole('dialog', { name: 'Sam' }).getByText("Sam's case").waitFor();
  await desk.keyboard.press('Escape');
  await desk.getByRole('button', { name: 'Previous month' }).click();
  await desk.getByText('December 2026').waitFor();
  await expect.poll(() => total(desk, 'Brought in').textContent()).toBe('$0');
  expect(await desk.getByRole('button', { name: /^Sam/ }).count()).toBe(1);

  const phone = await open(sam.email, { phone: true });
  await goTo(phone, 'Business');
  await phone.getByRole('button', { name: /^Smith & Co/ }).click();
  await expect.poll(() => total(phone, 'Brought in').textContent()).toBe('$1,200');
  const words = await phone.locator('main').innerText();
  for (const hidden of ['Ann', 'Bo', 'Only you see', 'Invite']) expect(words).not.toContain(hidden);
  expect(await phone.getByRole('navigation').getByRole('button').count()).toBe(5);
}, 60_000);

test.concurrent("the owner changes a rate and removes someone, and past work keeps its price", async ({ expect }) => {
  const { owner } = await firm(['Sam', 60]);
  const page = await open(owner.email);
  await goTo(page, 'Firm');
  await page.getByRole('button', { name: 'Edit Email' }).click();
  await page.getByRole('dialog').getByLabel('Hourly rate').fill('900');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await page.getByText('$900 an hour').waitFor();
  expect(await total(page, 'Brought in').textContent()).toBe('$600');
  await page.getByRole('button', { name: /^Sam/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove from firm' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, remove' }).click();
  await page.getByRole('button', { name: /^Sam.*Left/ }).waitFor();
  expect(await total(page, 'Brought in').textContent()).toBe('$600');
  expect((await call(owner.cookie, 'GET', '')).body.firm.people).toBe(1);
}, 60_000);

test.concurrent('resetting earnings keeps firm work, and leaving keeps your entries', async ({ expect }) => {
  const { owner, people: [sam] } = await firm(['Sam', 60]);
  const page = await open(sam.email);
  page.on('dialog', (d) => void d.accept());
  await goTo(page, 'My Business');
  await page.getByRole('button', { name: 'Reset Earnings' }).click();
  await page.getByText('Earnings reset').waitFor();
  await page.waitForTimeout(1500);
  expect((await site.saved(sam.cookie)).timeEntries).toHaveLength(1);
  await goTo(page, 'Firm');
  await page.getByRole('button', { name: 'Leave firm' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, leave' }).click();
  await page.getByText('You left Smith & Co').waitFor();
  expect(await page.getByRole('navigation').getByRole('button', { name: 'Firm', exact: true }).count()).toBe(0);
  expect((await site.saved(sam.cookie)).timeEntries).toHaveLength(1);
  expect((await call(owner.cookie, 'GET', '/month?month=2027-01')).body.totals.earned).toBe(600);
}, 60_000);

test.concurrent('a used invitation says so', async () => {
  const page = await site.open('/join/not-a-real-invitation', { phone: true, at: NOW });
  await page.getByRole('dialog').getByText('This invitation has run out or was already used').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Go to Halo' }).click();
  await page.getByRole('button', { name: 'Try demo' }).waitFor();
});

test.concurrent('the demo shows a firm that counts what you clock, without saving anything', async ({ expect }) => {
  const page = await site.open('/', { at: NOW });
  await page.getByRole('button', { name: 'Try demo' }).click();
  await goTo(page, 'Firm');
  await page.getByText('Only you see this part').waitFor();
  await expect.poll(() => total(page, 'Brought in').textContent()).toMatch(/^\$\d/);
  const before = await total(page, 'Brought in').textContent();
  await goTo(page, 'Today');
  await clock(page).getByRole('button', { name: 'Start task' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Firm', exact: true }).click(); // Their last task was personal
  await page.getByRole('dialog').getByRole('button', { name: 'Start', exact: true }).click();
  await page.clock.fastForward('01:00:00');
  await clock(page).getByRole('button', { name: /^Finish/ }).click();
  await goTo(page, 'Firm');
  await expect.poll(async () => { const t = await total(page, 'Brought in').textContent(); return /^\$\d/.test(t ?? '') && t !== before; }).toBe(true);
  await page.getByRole('button', { name: 'Invite someone' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Get a link' }).click();
  await page.getByRole('dialog').getByText('This is the demo').waitFor();
}, 60_000);

test('nothing crashed', ({ expect }) => { expect(site.problems).toEqual([]); });
