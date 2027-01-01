/** What a shared team adds up, and who may see it. */
import { expect, test } from 'vitest';
import { restoreCopy } from '../shared/copies';
import { addRates, atTeamRate, currentRates, teamMonth, priceOwn, sharedWork, sharedTotals, whose, withKept, type TeamPerson, type RateList } from '../shared/team';
import type { TimeEntry } from '../types';
import { account } from './support/halo';

const email = { id: 'email', name: 'Email', rate: 600 };
const call = { id: 'call', name: 'Call', rate: 300 };
const RATES: RateList[] = [{ from: '2027-01-04T00:00:00.000Z', tasks: [email, call], roundUp: false }];
const task = (id: string, minutes: number, o: Partial<TimeEntry> = {}): TimeEntry => {
  const startedAt = o.startedAt ?? '2027-01-05T15:00:00.000Z';
  return { id, taskTypeId: 'email', task: 'Email', rate: 600, team: 'f', date: '2027-01-05', startedAt, finishedAt: new Date(new Date(startedAt).getTime() + minutes * 60_000).toISOString(), ...o };
};
const spent = (id: string, amount: number, o: object = {}) => ({ id, name: 'Filing fee', amount, category: 'Other', date: '2027-01-05', team: 'f', ...o });
const work = (o: Record<string, unknown>, rates = RATES) => sharedWork(account(o) as any, 'f', rates);
const person = (name: string, o: Record<string, unknown>, more: Partial<TeamPerson> = {}): TeamPerson => ({ email: `${name}@example.com`, name, active: true, owner: false, work: work(o), ...more });

test('only finished work marked for this team is shared', () => {
  const r = work({
    timeEntries: [task('mine', 50, { client: 'Smith' }), task('running', 10, { finishedAt: undefined }), task('before-joining', 60, { team: undefined }), task('personal', 60, { personal: true }), task('other-team', 60, { team: 'x' })],
    expenses: [spent('fee', 85), spent('old', 10, { team: undefined }), spent('lunch', 12, { personal: true })],
    appointments: [{ id: 'a', status: 'COMPLETED', date: '2027-01-05', overridePrice: 75 }], bonusEntries: [{ id: 'b', amount: 20, date: '2027-01-05' }],
  });
  expect(r.tasks).toEqual([{ id: 'mine', task: 'Email', client: 'Smith', date: '2027-01-05', startedAt: '2027-01-05T15:00:00.000Z', finishedAt: '2027-01-05T15:50:00.000Z', minutes: 50, amount: 500 }]);
  expect(r.expenses).toEqual([{ id: 'fee', name: 'Filing fee', category: 'Other', date: '2027-01-05', amount: 85 }]);
});

test("the team's list decides the amount, not what a device sends", () => {
  const sent = [task('inflated', 60, { rate: 99_999, roundUp: true }), task('made-up', 60, { taskTypeId: 'nope', rate: 99_999 })];
  expect(work({ timeEntries: sent }).tasks.map((t) => [t.id, t.amount])).toEqual([['inflated', 600]]);
});

test('a new rate never changes work that started before it', () => {
  const rates = addRates(RATES, { tasks: [{ ...email, rate: 1000 }], roundUp: true }, new Date('2027-01-05T15:30:00Z'));
  expect(currentRates(rates).tasks).toEqual([{ ...email, rate: 1000 }]);
  const r = work({ timeEntries: [task('before', 50), task('after', 50, { startedAt: '2027-01-05T16:00:00.000Z' }), task('removed-task', 60, { taskTypeId: 'call' })] }, rates);
  expect(r.tasks.map((t) => [t.id, t.minutes, t.amount])).toEqual([['before', 50, 500], ['after', 54, 900], ['removed-task', 60, 300]]);
  // Started without a connection, after the task was taken off the list
  expect(atTeamRate(task('offline', 60, { taskTypeId: 'call', startedAt: '2027-01-06T10:00:00.000Z' }), rates)).toMatchObject({ rate: 300 });
  // Saving the same list again adds nothing
  expect(addRates(rates, currentRates(rates), new Date())).toBe(rates);
});

test('broken or hostile data from a member is left out', () => {
  const r = work({
    timeEntries: [null, 'x', task('no-date', 5, { date: 'soon' as any }), { ...task('bad-time', 5), startedAt: 'x', finishedAt: 'y' }, task('odd', 60, { client: { a: 1 } as any }), task('ok', 60, { client: 'y'.repeat(5000) })],
    expenses: [spent('nan', 'lots' as any), spent('inf', Infinity), spent('odd', 5, { name: { a: 1 } }), { team: 'f' }],
  });
  expect(r.tasks.map((t) => [t.id, t.client?.length])).toEqual([['odd', undefined], ['ok', 120]]);
  expect(r.expenses).toEqual([expect.objectContaining({ id: 'odd', name: 'Expense', amount: 5 })]);
  expect(sharedWork({ timeEntries: null, expenses: {} } as any, 'f', RATES)).toEqual({ tasks: [], expenses: [] });
});

test('a month adds up each person and the team', () => {
  const m = teamMonth([
    person('Sam', { timeEntries: [task('s', 50), task('s2', 60, { date: '2026-12-31' })], expenses: [spent('e', 85.1), spent('e2', 0.2)] }),
    person('Alex', { timeEntries: [task('a', 20), task('a2', 20)] }, { owner: true }),
    person('Gone', {}, { active: false }),
    person('New', {}),
  ], '2027-01');
  expect(m.totals).toEqual({ minutes: 90, earned: 900, spent: 85.3 });
  expect(m.people.map((p) => [p.name, p.minutes, p.earned, p.spent])).toEqual([['Alex', 40, 400, 0], ['New', 0, 0, 0], ['Sam', 50, 500, 85.3]]);
});

test('the team sees totals once three people have earned something that month', () => {
  const three = ['A', 'B', 'C'].map((n) => person(n, { timeEntries: [task(n, 60)] }));
  expect(sharedTotals(teamMonth(three, '2027-01'))).toEqual({ minutes: 180, earned: 1800, spent: 0 });
  expect(sharedTotals(teamMonth(three.slice(1), '2027-01'))).toBeNull();
  // Someone with no paid time hides nobody
  expect(sharedTotals(teamMonth([...three.slice(1), person('D', { timeEntries: [task('d', 0)], expenses: [spent('x', 5)] })], '2027-01'))).toBeNull();
  expect(sharedTotals(teamMonth(three, '2026-12'))).toBeNull();
});

test('what someone left behind stays as it was, and counts once', () => {
  const kept = work({ timeEntries: [task('old', 60)], expenses: [spent('fee', 5)] });
  const live = work({ timeEntries: [task('old', 600), task('new', 30)], expenses: [spent('fee', 500)] });
  const all = withKept(kept, live);
  expect(all.tasks.map((t) => [t.id, t.minutes])).toEqual([['old', 60], ['new', 30]]);
  expect(all.expenses.map((e) => e.amount)).toEqual([5]);
});

test("a person's own screens show the team's amount", () => {
  const entries = [task('a', 50, { rate: 1 }), task('b', 50, { rate: 1, team: undefined })];
  const own = priceOwn(entries, { id: 'f', rates: RATES });
  expect(own.map((e) => e.rate)).toEqual([600, 1]);
  expect(priceOwn(own, { id: 'f', rates: RATES })).toBe(own); // Nothing to change, so nothing to save
});

test('entries say whose they are', () => {
  expect([{}, { personal: true }].map((x) => whose(x))).toEqual(['Business', 'Personal']); // Not in a team
  expect([{}, { team: 'f' }, { team: 'old' }, { personal: true, team: 'f' }].map((x) => whose(x, 'f'))).toEqual(['Not shared', 'Team', 'Not shared', 'Personal']);
});

test('restoring a copy leaves team work alone', () => {
  const now = account({ timeEntries: [task('fixed', 50), task('since', 20), task('since-own', 20, { team: undefined }), task('made-personal', 5, { team: undefined, personal: true })], expenses: [spent('since', 9)] }) as any;
  const copy = account({ timeEntries: [task('fixed', 10), task('deleted', 30), task('made-personal', 5), task('own', 10, { team: undefined })] }) as any;
  const r = restoreCopy(now, copy);
  const by = Object.fromEntries(r.timeEntries.map((e) => [e.id, e]));
  expect(Object.keys(by).sort()).toEqual(['deleted', 'fixed', 'made-personal', 'own', 'since']);
  expect(by.fixed.finishedAt).toBe(now.timeEntries[0].finishedAt);
  expect(by['made-personal']).toMatchObject({ personal: true }); // Never shared again by a restore
  expect(by['made-personal'].team).toBeUndefined();
  expect(r.expenses.map((e) => e.id)).toEqual(['since']);
});
