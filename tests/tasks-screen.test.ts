/** The task clock and daily copies in real browsers. */
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, test } from 'vitest';
import { goTo, startSite, type Site } from './support/browser';

const NOW = new Date('2027-01-05T10:20:00');
let site: Site;
beforeAll(async () => { site = await startSite(); site.halo.setNow(NOW.toISOString()); });
afterAll(() => site?.close());

const email = { id: 'email', name: 'Email', rate: 600 };
const call = { id: 'call', name: 'Call', rate: 300 };
const at = (time: string, day = '2027-01-05') => new Date(`${day}T${time}:00`).toISOString();
const done = (id: string, start: string, finish: string, o: object = {}) => ({ id, taskTypeId: 'email', task: 'Email', rate: 600, date: '2027-01-05', startedAt: at(start), finishedAt: at(finish), ...o });
const owner = (over: object = {}, business: object = {}) => site.newOwner({ ...over }, { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, taskTypes: [email, call], ...business });
const clock = (page: Page) => page.getByRole('region', { name: 'Task clock' });
const money = (page: Page, name: string) => page.locator('dl > div', { has: page.getByText(name, { exact: true }) }).locator('dd');
const open = async (address: string, o: object = {}) => { const page = await site.open('/', { at: NOW, ...o }); await site.signIn(page, address); return page; };

test.concurrent('a first task is set up, runs while Halo is closed, and is paid by the minute', async ({ expect }) => {
  const me = await owner({}, { taskTypes: undefined });
  const phone = await open(me.email, { phone: true });
  await clock(phone).getByRole('button', { name: 'Start task' }).click();
  const sheet = phone.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Start', exact: true }).click();
  await sheet.getByRole('alert').getByText('Enter a name for the task.').waitFor();
  await sheet.getByLabel('Task name').fill('Email');
  await sheet.getByLabel('Hourly rate').fill('600');
  await sheet.getByLabel('Client or case').fill('Smith case');
  await sheet.getByRole('button', { name: 'Start', exact: true }).click();
  await clock(phone).getByText('$0 so far').waitFor();
  await expect.poll(async () => (await site.saved(me.cookie)).timeEntries.length).toBe(1);

  // Halo is closed, and opened on a computer 50 minutes later.
  await phone.close();
  const desk = await open(me.email, { at: new Date('2027-01-05T11:10:12') });
  await clock(desk).getByText('00:50:1').waitFor();
  await clock(desk).getByText('$500 so far').waitFor();
  await clock(desk).getByText('Smith case').waitFor();
  expect(await money(desk, 'Earned today').textContent()).toBe('$0'); // Not earned until it is finished
  await clock(desk).getByRole('button', { name: 'Finish Email' }).click();
  await clock(desk).getByRole('button', { name: /^Email.*Smith case, 50 min.*\$500/ }).waitFor();
  expect(await money(desk, 'Earned today').textContent()).toBe('$500');
  await clock(desk).getByRole('button', { name: 'Start task' }).waitFor();
  await expect.poll(async () => (await site.saved(me.cookie)).timeEntries[0].finishedAt).toBeTruthy();
  expect((await site.saved(me.cookie)).businessProfile.taskTypes).toMatchObject([{ name: 'Email', rate: 600 }]);
});

test.concurrent('switching finishes the task that was running', async ({ expect }) => {
  const me = await owner({ timeEntries: [done('a', '09:20', '10:00', { finishedAt: undefined })] });
  const page = await open(me.email, { phone: true });
  await clock(page).getByRole('button', { name: 'Switch task' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByText('Starting this finishes Email.').waitFor();
  await sheet.locator('label', { has: page.getByRole('radio', { name: /^Call/ }) }).click();
  await sheet.getByRole('button', { name: 'Personal' }).click();
  await sheet.getByRole('button', { name: 'Start', exact: true }).click();
  await clock(page).getByRole('button', { name: 'Finish Call' }).waitFor();
  await clock(page).getByRole('button', { name: /^Email.*1 h.*\$600/ }).waitFor();
  await expect.poll(async () => (await site.saved(me.cookie)).timeEntries.map((e: any) => [e.task, !!e.finishedAt, !!e.personal])).toEqual([['Email', true, false], ['Call', false, true]]);
});

test.concurrent('a forgotten task is pointed out and its times can be fixed', async ({ expect }) => {
  const me = await owner({ timeEntries: [done('a', '16:00', '17:00', { date: '2027-01-04', startedAt: at('16:00', '2027-01-04'), finishedAt: undefined })] });
  const page = await open(me.email, { phone: true });
  await clock(page).getByText('Did you forget to finish it?').waitFor();
  await clock(page).getByRole('button', { name: 'Edit Email' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Finish').fill('17:30');
  await sheet.getByText('1 h 30 min, $900').waitFor();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await clock(page).getByRole('button', { name: 'Start task' }).waitFor();
  await expect.poll(async () => (await site.saved(me.cookie)).timeEntries[0].finishedAt).toBe(at('17:30', '2027-01-04'));
});

test.concurrent('finishing a task that began yesterday says where it was counted', async ({ expect }) => {
  const me = await owner({ timeEntries: [done('a', '23:30', '23:30', { date: '2027-01-04', startedAt: at('23:30', '2027-01-04'), finishedAt: undefined })] });
  const page = await open(me.email, { at: new Date('2027-01-05T00:30:00') });
  await clock(page).getByRole('button', { name: 'Finish Email' }).click();
  await clock(page).getByText('Email: 1 h, $600. Counted on Mon, Jan 4.').first().waitFor();
  expect(await money(page, 'Earned today').textContent()).toBe('$0');
});

test.concurrent('a finished task can be changed or deleted, and mistakes are explained', async ({ expect }) => {
  const me = await owner({ timeEntries: [done('a', '09:00', '09:50')] });
  const page = await open(me.email, { phone: true });
  const row = clock(page).getByRole('button', { name: /^Email/ });
  const sheet = page.getByRole('dialog');
  await row.click();
  await sheet.getByLabel('Finish').fill('11:30');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await sheet.getByRole('alert').getByText("That finish time hasn't happened yet.").waitFor();
  await sheet.getByLabel('Finish').fill('10:00');
  await sheet.getByLabel('Task', { exact: true }).selectOption('Call');
  expect(await sheet.getByLabel('Hourly rate').inputValue()).toBe('300');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await clock(page).getByRole('button', { name: /^Call.*1 h.*\$300/ }).click();
  await sheet.getByRole('button', { name: 'Delete' }).click();
  await sheet.getByRole('button', { name: 'Yes, delete' }).click();
  await expect.poll(async () => (await site.saved(me.cookie)).timeEntries).toEqual([]);
});

test.concurrent('rates and rounding are set in Settings', async ({ expect }) => {
  const me = await owner();
  const page = await open(me.email);
  await goTo(page, 'Settings');
  const rates = page.getByRole('region', { name: 'Task rates' });
  await rates.getByRole('button', { name: 'Edit Email' }).click();
  await page.getByRole('dialog').getByLabel('Hourly rate').fill('450');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await rates.getByText('$450 an hour').waitFor();
  await rates.getByRole('button', { name: 'Add task' }).click();
  await page.getByRole('dialog').getByLabel('Task name').fill('email');
  await page.getByRole('dialog').getByLabel('Hourly rate').fill('5');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await page.getByRole('dialog').getByRole('alert').getByText('You already have a task called Email.').waitFor();
  await page.getByRole('dialog').getByLabel('Task name').fill('Filing');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await rates.getByRole('switch', { name: 'Round up to 6 minutes' }).check();
  await expect.poll(async () => { const b = (await site.saved(me.cookie)).businessProfile; return [b.roundUpTasks, ...b.taskTypes.map((t: any) => `${t.name} ${t.rate}`)]; }).toEqual([true, 'Email 450', 'Call 300', 'Filing 5']);
  await goTo(page, 'Today');
  await clock(page).getByRole('button', { name: 'Start task' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start', exact: true }).click();
  await clock(page).getByText('$45 so far').waitFor(); // The first 6 minutes
});

test.concurrent('My Business keeps the business and personal sides apart', async ({ expect }) => {
  const me = await owner({
    timeEntries: [done('a', '09:00', '09:50'), done('b', '08:00', '08:10', { personal: true })],
    expenses: [{ id: 'x', name: 'Stamps', amount: 40, category: 'Supplies', date: '2027-01-05' }],
  });
  const page = await open(me.email);
  await goTo(page, 'My Business');
  const gross = page.getByText('Gross Revenue', { exact: true }).locator('../..');
  await gross.getByText('$600.00').waitFor();
  await page.getByRole('button', { name: 'Stamps is the business\'s. Make it personal' }).click();
  await page.getByRole('group', { name: 'Whose money' }).getByRole('button', { name: 'Business' }).click();
  await gross.getByText('$500.00').waitFor();
  expect(await page.getByText('Stamps').count()).toBe(0);
  await page.getByRole('group', { name: 'Whose money' }).getByRole('button', { name: 'Personal' }).click();
  await gross.getByText('$100.00').waitFor();
  await page.getByText('Stamps').waitFor();
  await page.getByPlaceholder('e.g. Shampoo restock').fill('Taxi');
  await page.getByLabel('Expense amount').fill('12');
  await page.getByRole('button', { name: 'Record Expense' }).click(); // Recorded on the side being looked at
  await expect.poll(async () => (await site.saved(me.cookie)).expenses.map((e: any) => [e.name, !!e.personal])).toEqual([['Stamps', true], ['Taxi', true]]);
  await page.getByRole('button', { name: /^Edit Email/ }).click();
  await page.getByRole('dialog').getByLabel('Finish').waitFor();
});

test.concurrent('earnings can be reset and brought back from Settings', async ({ expect }) => {
  const running = done('b', '10:00', '10:00', { finishedAt: undefined });
  const me = await owner({ timeEntries: [done('a', '09:00', '09:50'), running], bonusEntries: [{ id: 'b', description: 'Tip', amount: 20, date: '2027-01-05' }] });
  const page = await open(me.email);
  page.on('dialog', (d) => void d.accept());
  await goTo(page, 'My Business');
  await page.getByRole('button', { name: 'Reset Earnings' }).click();
  await page.getByText('You can bring them back from Settings for 7 days.').waitFor();
  await expect.poll(async () => { const d = await site.saved(me.cookie); return [d.timeEntries.map((e: any) => e.id), d.bonusEntries.length]; }).toEqual([['b'], 0]);
  await goTo(page, 'Settings');
  const copies = page.getByRole('region', { name: 'Daily copies' });
  await copies.getByText(/^Before an earnings reset/).waitFor();
  await copies.getByRole('button', { name: /^Restore/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await page.getByText('Restored.').waitFor();
  await goTo(page, 'Today');
  await expect.poll(() => money(page, 'Earned today').textContent()).toBe('$520');
});

test.concurrent('Save Points are gone', async ({ expect }) => {
  const page = await open((await owner()).email, { phone: true });
  expect(await page.getByRole('navigation').getByRole('button').allTextContents()).toEqual(['Today', 'Clients', 'Calendar', 'Business', 'Settings']);
});

test('no page crashed along the way', ({ expect }) => { expect(site.problems).toEqual([]); });
