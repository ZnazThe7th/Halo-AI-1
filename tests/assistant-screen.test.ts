/** The assistant in real browsers, with a stand-in for the AI that does what each question says. */
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, test } from 'vitest';
import { goTo, startSite, type Site } from './support/browser';
import { internet, OUTLOOK, OUTLOOK_LINK } from './support/calendars';
import { assistantFor, type Script } from './support/ai';

const NOW = new Date('2027-01-05T10:20:00');
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const ai = assistantFor({
  'move Jane to Friday at 3': [{ action: 'moveAppointment', input: { who: 'Jane', toDate: '2027-01-08', toTime: '15:00' } }],
  'no, thursday': [{ action: 'moveAppointment', input: { who: 'Jane', toDate: '2027-01-07', toTime: '15:00' } }],
  'cancel Jane': [{ action: 'cancelAppointment', input: { who: 'Jane' } }],
  'start emails': [{ action: 'startTask', input: { task: 'Email', rate: 600 } }],
  'finish it': [{ action: 'finishTask', input: {} }],
  'add client Zed Hall and $12.50 for paper': [{ action: 'addClient', input: { name: 'Zed Hall' } }, { action: 'addExpense', input: { name: 'Paper', amount: 12.5, category: 'Supplies' } }],
  "what's my day like?": [{ action: 'getSchedule', input: { from: '2027-01-05', to: '2027-01-05' } }],
} satisfies Script);
let site: Site;
beforeAll(async () => { site = await startSite({ fetch: internet({ [OUTLOOK_LINK]: OUTLOOK }).fetch, complete: ai.complete }); site.halo.setNow(NOW.toISOString()); });
afterAll(() => site?.close());

const jane = { id: 'a', clientId: 'a', clientName: 'Jane Doe', serviceId: 'piano', date: '2027-01-05', time: '14:00', status: 'CONFIRMED', eventType: 'APPOINTMENT' };
const owner = (over: object = {}, business: object = {}) => site.newOwner({ appointments: [jane], ...over }, { timezone, workingHours: { start: '09:00', end: '18:00' }, ...business });
const saved = async (cookie: string) => (await site.halo.call('GET', '/api/load', { cookie })).body;
async function chatOf(address: string, o: object = {}) {
  const page = await site.open('/', { at: NOW, ...o });
  await site.signIn(page, address);
  await page.getByRole('button', { name: "Ask Halo's assistant" }).click();
  const chat = page.getByRole('dialog', { name: 'Ask Halo' });
  const say = async (text: string) => { await chat.getByLabel('Ask or tell Halo something').fill(text); await page.keyboard.press('Enter'); };
  return { page, chat, say };
}
const card = (chat: ReturnType<Page['getByRole']>, name: string) => chat.getByRole('region', { name });

test.concurrent('moving an appointment happens only after Confirm', async ({ expect }) => {
  const o = await owner();
  const { page, chat, say } = await chatOf(o.email, { phone: true });
  await say('move Jane to Friday at 3');
  const move = card(chat, 'Move appointment');
  await move.getByText('Fri, Jan 8, 3:00 PM').waitFor();
  await move.getByText('No clashes.').waitFor();
  await move.getByText("Halo won't tell Jane Doe").waitFor();
  await say('yes do it');
  await chat.getByText('You said: yes do it').waitFor();
  expect((await saved(o.cookie)).appointments[0]).toMatchObject({ date: '2027-01-05', time: '14:00' });
  await move.getByRole('button', { name: 'Confirm' }).dblclick();
  await move.getByText('Done.').waitFor();
  expect(await move.getByRole('button').count()).toBe(0);
  await expect.poll(async () => (await saved(o.cookie)).appointments.map((a: any) => [a.id, a.date, a.time])).toEqual([['a', '2027-01-08', '15:00']]);
  await chat.getByRole('button', { name: 'Close' }).click();
  await page.getByText('Coming up').waitFor();
  // The conversation is still there
  await page.getByRole('button', { name: "Ask Halo's assistant" }).click();
  await chat.getByText('move Jane to Friday at 3').waitFor();
}, 40_000);

test.concurrent('Leave as is on a card changes nothing', async ({ expect }) => {
  const o = await owner();
  const { chat, say } = await chatOf(o.email);
  await say('cancel Jane');
  await card(chat, 'Cancel appointment').getByRole('button', { name: 'Leave as is' }).click();
  await chat.getByText('Nothing was changed.').waitFor();
  expect((await saved(o.cookie)).appointments[0].status).toBe('CONFIRMED');
}, 40_000);

test.concurrent('a card made before a change elsewhere does nothing, and a new one is offered', async ({ expect }) => {
  const o = await owner();
  const { page, chat, say } = await chatOf(o.email);
  await say('move Jane to Friday at 3');
  await card(chat, 'Move appointment').waitFor();
  const { revision, email: _e, ...now } = await saved(o.cookie);
  await site.halo.call('POST', '/api/save', { cookie: o.cookie, body: { ...now, revision, appointments: [{ ...jane, time: '16:00' }] } });
  await page.evaluate(() => window.dispatchEvent(new Event('focus'))); // The tab picks up the change
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByText('4:00', { exact: false }).first().waitFor({ state: 'attached' });
  await card(chat, 'Move appointment').getByRole('button', { name: 'Confirm' }).click();
  await chat.getByText('Something changed since then').waitFor();
  await chat.getByText('Tue, Jan 5, 4:00 PM').waitFor();
  expect((await saved(o.cookie)).appointments[0]).toMatchObject({ date: '2027-01-05', time: '16:00' });
  await card(chat, 'Move appointment').last().getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await saved(o.cookie)).appointments[0].date).toBe('2027-01-08');
}, 40_000);

test.concurrent('a corrected card replaces the one before it', async ({ expect }) => {
  const o = await owner();
  const { chat, say } = await chatOf(o.email);
  await say('move Jane to Friday at 3');
  await card(chat, 'Move appointment').getByText('Fri, Jan 8, 3:00 PM').waitFor();
  await say('no, thursday');
  await chat.getByText('Replaced by the card below.').waitFor();
  expect(await chat.getByRole('button', { name: 'Confirm' }).count()).toBe(1);
  await chat.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await saved(o.cookie)).appointments[0].date).toBe('2027-01-07');
}, 40_000);

test.concurrent('the clock, a client and an expense', async ({ expect }) => {
  const o = await owner();
  const { page, chat, say } = await chatOf(o.email, { phone: true });
  await say('start emails');
  await card(chat, 'Start task').getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await saved(o.cookie)).timeEntries.length).toBe(1);
  await page.clock.fastForward(10 * 60_000);
  await say('finish it');
  await card(chat, 'Finish task').getByRole('button', { name: 'Confirm' }).click();
  await card(chat, 'Finish task').getByText(/Done\. 10 min, \$10\d/).waitFor();
  await say('add client Zed Hall and $12.50 for paper');
  await card(chat, 'Add client').getByRole('button', { name: 'Confirm' }).click();
  await card(chat, 'Add expense').getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => { const s = await saved(o.cookie); return [s.clients.map((c: any) => c.name), s.expenses.map((e: any) => e.amount), !!s.timeEntries[0].finishedAt]; }).toEqual([['Zed Hall'], [12.5], true]);
}, 40_000);

test.concurrent("busy times from another calendar are on the card", async () => {
  const o = await owner({ appointments: [{ ...jane, date: '2027-01-05' }] });
  const busy = new Date('2027-01-08T15:00:00').getTime();
  await site.halo.call('POST', '/api/calendar/sources', { cookie: o.cookie, body: { link: OUTLOOK_LINK, timezone } });
  const row = `${site.halo.db.url}/rest/v1/calendar_sources?user_email=eq.${encodeURIComponent(o.email)}`;
  await fetch(row, { method: 'PATCH', headers: { apikey: site.halo.db.serviceKey, 'content-type': 'application/json' }, body: JSON.stringify({ busy: [[busy, busy + 3_600_000]] }) });
  const { chat, say } = await chatOf(o.email);
  await say('move Jane to Friday at 3');
  await card(chat, 'Move appointment').getByText("You're busy in your other calendar, 3:00 PM to 4:00 PM.").waitFor();
}, 40_000);

test.concurrent('hiding names: the switch is saved, and no saved name is sent', async ({ expect }) => {
  const o = await owner({}, { name: 'Quiet Studio' });
  const { page, chat, say } = await chatOf(o.email);
  await chat.getByRole('button', { name: 'Close' }).click();
  await goTo(page, 'Settings');
  await page.getByRole('switch', { name: 'Hide client names from the AI' }).click();
  await expect.poll(async () => (await saved(o.cookie)).businessProfile.hideNamesFromAi).toBe(true);
  await page.getByRole('button', { name: "Ask Halo's assistant" }).click();
  await chat.getByText('Saved client names are hidden.').waitFor();
  await say("what's my day like?");
  await chat.getByText(/Jane Doe/).waitFor();
  const sent = ai.sent.filter((m) => JSON.stringify(m).includes('Quiet Studio')).map((m) => JSON.stringify(m)).join('\n');
  expect(sent).toMatch(/Client 1/);
  expect(sent).not.toMatch(/Jane|Doe/);
}, 40_000);

test.concurrent('when the AI fails it says so, and the question can be tried again', async () => {
  const o = await owner();
  const { chat, say } = await chatOf(o.email);
  await say('fail once');
  await chat.getByRole('alert').getByText(/could not answer/).waitFor();
  await chat.getByRole('button', { name: 'Try again' }).click();
  await chat.getByText('You said: fail once').waitFor();
}, 40_000);

test.concurrent('the demo explains it and asks nobody', async ({ expect }) => {
  const page = await site.open('/', { phone: true, at: NOW });
  const asked: string[] = [];
  page.on('request', (r) => { if (/api\/(ai|calendar)/.test(r.url())) asked.push(r.url()); });
  await page.getByRole('button', { name: 'Try demo' }).click();
  await page.getByRole('button', { name: "Ask Halo's assistant" }).click();
  await page.getByRole('dialog').getByText("isn't part of the demo").waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in' }).click();
  await page.getByPlaceholder('name@example.com').waitFor();
  expect(asked).toEqual([]);
}, 40_000);

test('no page crashed', ({ expect }) => { expect(site.problems.filter((p) => !/502/.test(p))).toEqual([]); });
