/** What the assistant can look up and prepare. No AI is involved: these are Halo's own rules. */
import { expect, test } from 'vitest';
import { ACTIONS, instructions, runAction, sameCard, type World } from '../shared/assistant';
import type { MyTeam } from '../shared/team';

const zone = 'America/New_York';
// Tuesday, January 5, 2027, 10:20 in New York
const now = new Date('2027-01-05T15:20:00Z');
const services = [
  { id: 'piano', name: 'Piano Lesson', durationMin: 60, price: 75, description: '' },
  { id: 'theory', name: 'Music Theory', durationMin: 30, price: 40, description: '' },
  { id: 'group', name: 'Group Class', durationMin: 60, price: 20, description: '', pricePerPerson: true },
];
const client = (id: string, name: string) => ({ id, name, email: `${id}@secret.com`, phone: '555-0100', notes: ['private note'], preferences: 'likes tea', lastVisit: null });
const visit = (id: string, clientName: string, date: string, time: string, o: object = {}) =>
  ({ id, clientId: id, clientName, clientIds: [id], clientNames: [clientName], serviceId: 'piano', date, time, status: 'CONFIRMED', eventType: 'APPOINTMENT', notes: 'private note', ...o });
const running = { id: 'r', taskTypeId: 'email', task: 'Email', rate: 600, client: 'Smith case', date: '2027-01-05', startedAt: '2027-01-05T15:02:00Z' };

function world(over: Partial<World['account']> = {}, rest: Partial<Omit<World, 'account'>> = {}): World {
  return {
    account: {
      businessProfile: { name: 'Harmony', ownerName: 'Ana', email: 'owner@secret.com', category: 'Music', themePreference: 'dark', services, taxRate: 0, monthlyRevenueGoal: 1000, workingHours: { start: '09:00', end: '17:00' }, taskTypes: [{ id: 'email', name: 'Email', rate: 600 }, { id: 'call', name: 'Call', rate: 300 }] },
      clients: [client('jane', 'Jane Doe'), client('bo', 'Bo Diaz')],
      appointments: [visit('a', 'Jane Doe', '2027-01-05', '14:00'), visit('b', 'Bo Diaz', '2027-01-07', '15:00')],
      expenses: [], ratings: [], bonusEntries: [], timeEntries: [], ...over,
    } as World['account'],
    team: null, busy: [], now, zone, ...rest,
  };
}
const card = (name: string, input: object, w = world()) => { const r = runAction(name, input, w); if (!('card' in r)) throw new Error(JSON.stringify(r)); return r.card; };
const problem = (name: string, input: object, w = world()) => { const r = runAction(name, input, w); if (!('problem' in r)) throw new Error(JSON.stringify(r)); return r.problem; };
const found = (name: string, input: object, w = world()): any => { const r = runAction(name, input, w); if (!('found' in r)) throw new Error(JSON.stringify(r)); return r.found; };

// ---- Rules for every action ----

test('only the agreed actions exist, and an unknown one is a plain answer', () => {
  expect(ACTIONS.map((a) => a.name).sort()).toEqual(['addClient', 'addExpense', 'addToCalendar', 'cancelAppointment', 'completeAppointment', 'findClients', 'findFreeTimes', 'finishTask', 'getMoney', 'getSchedule', 'getWork', 'moveAppointment', 'startTask']);
  expect(problem('deleteEverything', {})).toMatch(/can't do that/);
});

test('nonsense from the AI is a plain answer, never a crash or a card', () => {
  for (const { name } of ACTIONS) for (const input of [null, [], 'x', { who: {}, name: 5, task: [], date: 'soon', toDate: '2027-02-31', time: '25:99', toTime: 9, amount: 'lots', from: 1, to: {}, minutes: -5 }]) {
    const r = runAction(name, input, world());
    if (name.startsWith('find') || name.startsWith('get')) expect('found' in r || 'problem' in r).toBe(true);
    else expect(r, name).toHaveProperty('problem');
  }
});

test('nothing is changed by preparing a card', () => {
  const w = world({ timeEntries: [running] as never });
  const before = JSON.stringify(w.account);
  card('moveAppointment', { who: 'Jane Doe', toDate: '2027-01-06', toTime: '10:00' }, w);
  card('finishTask', {}, w);
  card('addClient', { name: 'New Person' }, w);
  expect(JSON.stringify(w.account)).toBe(before);
});

// ---- Appointments ----

test('moving shows both times and saves exactly those', () => {
  const c = card('moveAppointment', { who: 'jane', toDate: '2027-01-08', toTime: '15:00' });
  expect(c).toMatchObject({ title: 'Move appointment', lines: ['Jane Doe, Piano Lesson'], move: { from: 'Tue, Jan 5, 2:00 PM', to: 'Fri, Jan 8, 3:00 PM' } });
  expect(c.notes).toEqual(['No clashes.', "Halo won't tell Jane Doe, so let them know."]);
  expect(c.change).toMatchObject({ kind: 'appointments', save: [{ id: 'a', date: '2027-01-08', time: '15:00', notes: 'private note', status: 'CONFIRMED' }] });
});

test('clashes are shown: with Halo, another calendar, closing time and the past', () => {
  expect(card('moveAppointment', { who: 'Jane', toDate: '2027-01-07', toTime: '15:30' }).notes).toContain('Clashes with Bo Diaz, 3:00 PM to 4:00 PM.');
  const busy: [number, number][] = [[Date.parse('2027-01-08T20:00:00Z'), Date.parse('2027-01-08T21:30:00Z')]];
  expect(card('moveAppointment', { who: 'Jane', toDate: '2027-01-08', toTime: '15:30' }, world({}, { busy })).notes).toContain("You're busy in your other calendar, 3:00 PM to 4:30 PM.");
  expect(card('moveAppointment', { who: 'Jane', toDate: '2027-01-08', toTime: '16:30' }).notes).toContain('Outside your working hours, 9:00 AM to 5:00 PM.');
  expect(card('moveAppointment', { who: 'Jane', toDate: '2027-01-04', toTime: '10:00' }).notes).toContain('This time has already passed.');
  const unsure = card('moveAppointment', { who: 'Jane', toDate: '2027-01-08', toTime: '10:00' }, world({}, { busy: null })).notes;
  expect(unsure).toContain("Halo couldn't check your other calendars.");
  expect(unsure).not.toContain('No clashes.');
});

test('an appointment never clashes with its own old time, or with a cancelled one', () => {
  const w = world({ appointments: [visit('a', 'Jane Doe', '2027-01-06', '14:00'), visit('x', 'Bo Diaz', '2027-01-06', '14:30', { status: 'CANCELLED' })] as never });
  expect(card('moveAppointment', { who: 'Jane', toDate: '2027-01-06', toTime: '14:30' }, w).notes[0]).toBe('No clashes.');
});

test('it asks instead of guessing', () => {
  const two = world({ clients: [client('1', 'Jane Doe'), client('2', 'Jane Smith')], appointments: [visit('a', 'Jane Doe', '2027-01-06', '14:00'), visit('b', 'Jane Smith', '2027-01-07', '14:00')] } as never);
  expect(problem('cancelAppointment', { who: 'Jane' }, two)).toMatch(/Jane Doe.*Jane Smith/);
  expect(problem('addToCalendar', { type: 'appointment', who: 'Jane', service: 'Piano Lesson', date: '2027-01-09', time: '10:00' }, two)).toMatch(/Jane Doe.*Jane Smith/);
  const twice = world({ appointments: [visit('a', 'Jane Doe', '2027-01-06', '14:00'), visit('b', 'Jane Doe', '2027-01-08', '14:00')] as never });
  expect(problem('cancelAppointment', { who: 'Jane' }, twice)).toMatch(/Wed, Jan 6, 2:00 PM.*Fri, Jan 8, 2:00 PM/);
  expect(card('cancelAppointment', { who: 'Jane', date: '2027-01-08' }, twice).lines[1]).toBe('Fri, Jan 8, 2:00 PM');
  expect(problem('addToCalendar', { type: 'appointment', who: 'Bo Diaz', date: '2027-01-09', time: '10:00' })).toMatch(/service.*Piano Lesson.*Music Theory/i);
  expect(problem('addToCalendar', { type: 'appointment', who: 'Bo Diaz', service: 'Haircut', date: '2027-01-09', time: '10:00' })).toMatch(/Haircut.*Piano Lesson/);
  expect(problem('addToCalendar', { type: 'appointment', who: 'Bo Diaz', service: 'Piano Lesson', date: '2027-01-09' })).toMatch(/time/);
  expect(problem('cancelAppointment', { who: 'Zed' })).toMatch(/no open appointment.*Zed/i);
});

test('adding uses the saved client, and says when someone is new', () => {
  const c = card('addToCalendar', { type: 'appointment', who: 'bo', service: 'music theory', date: '2027-01-09', time: '10:00' });
  expect(c).toMatchObject({ title: 'Add appointment', lines: ['Bo Diaz, Music Theory', 'Sat, Jan 9, 10:00 AM to 10:30 AM', '$40'], change: { save: [{ clientId: 'bo', clientName: 'Bo Diaz', serviceId: 'theory', status: 'CONFIRMED', date: '2027-01-09', time: '10:00' }] } });
  expect(card('addToCalendar', { type: 'appointment', who: 'Zed Hall', service: 'Piano', date: '2027-01-09', time: '10:00' }).notes).toContain("Zed Hall isn't in your client list yet.");
  expect(card('addToCalendar', { type: 'appointment', who: 'Bo Diaz', service: 'Group Class', people: 4, date: '2027-01-09', time: '10:00' }).lines).toContain('$80 for 4 people');
});

test('meetings and blocked time need no service', () => {
  expect(card('addToCalendar', { type: 'meeting', who: 'Bank', date: '2027-01-09', time: '10:00' })).toMatchObject({ title: 'Add meeting', lines: ['Bank', 'Sat, Jan 9, 10:00 AM to 10:30 AM'], change: { save: [{ eventType: 'MEETING' }] } });
  expect(card('addToCalendar', { type: 'blocked', date: '2027-01-09', time: '12:00' })).toMatchObject({ title: 'Block time', change: { save: [{ status: 'BLOCKED' }] } });
});

test('only the named day of a repeating appointment changes', () => {
  const weekly = visit('w', 'Jane Doe', '2026-12-29', '14:00', { recurrence: { frequency: 'WEEKLY', interval: 1 } });
  const w = world({ appointments: [weekly] as never });
  expect(problem('cancelAppointment', { who: 'Jane' }, w)).toMatch(/Tue, Jan 5.*Tue, Jan 12/);
  const cancel = card('cancelAppointment', { who: 'Jane', date: '2027-01-12' }, w);
  expect(cancel.notes).toContain('Only this day. The other repeats stay.');
  expect(cancel.change).toMatchObject({ save: [{ date: '2027-01-12', status: 'CANCELLED' }] });
  const move = card('moveAppointment', { who: 'Jane', date: '2027-01-12', toDate: '2027-01-13', toTime: '09:00' }, w);
  if (move.change.kind !== 'appointments') throw new Error();
  expect(move.change.save).toHaveLength(2);
  const after = world({ appointments: [weekly, ...move.change.save] as never });
  const days = found('getSchedule', { from: '2027-01-12', to: '2027-01-19' }, after).days;
  expect(days.map((d: any) => [d.date, d.entries.filter((e: any) => e.status !== 'cancelled').map((e: any) => e.time)])).toEqual([['2027-01-12', []], ['2027-01-13', ['9:00 AM']], ['2027-01-19', ['2:00 PM']]]);
});

test('completing and cancelling', () => {
  const done = card('completeAppointment', { who: 'Jane' });
  expect(done).toMatchObject({ title: 'Complete appointment', change: { save: [{ id: 'a', status: 'COMPLETED' }] } });
  expect(done.notes).toEqual(["It hasn't started yet.", 'Adds $75 to your earnings.']);
  expect(card('cancelAppointment', { who: 'Jane' })).toMatchObject({ title: 'Cancel appointment', notes: ["Halo won't tell Jane Doe, so let them know."], change: { save: [{ id: 'a', status: 'CANCELLED' }] } });
});

test('a card is out of date as soon as what it is about changes', () => {
  const input = { who: 'Jane', toDate: '2027-01-08', toTime: '15:00' };
  const first = card('moveAppointment', input);
  expect(sameCard(first, card('moveAppointment', input))).toBe(true);
  const noted = world(); (noted.account.appointments[0] as any).notes = 'changed on another device';
  expect(sameCard(first, card('moveAppointment', input, noted))).toBe(false);
  const taken = world(); taken.account.appointments.push(visit('c', 'Zed', '2027-01-08', '15:00') as never);
  expect(sameCard(first, card('moveAppointment', input, taken))).toBe(false);
});

// ---- Tasks, clients, expenses ----

test('the clock starts, switches and finishes', () => {
  expect(card('startTask', { task: 'email', client: 'Smith case' })).toMatchObject({ title: 'Start task', lines: ['Email, $600 an hour', 'For Smith case', 'Business'], change: { kind: 'start', task: { type: { id: 'email' }, client: 'Smith case' } } });
  const w = world({ timeEntries: [running] as never });
  expect(card('startTask', { task: 'Call' }, w)).toMatchObject({ title: 'Switch task', notes: ['Finishes Email, which started at 10:02 AM.'] });
  expect(card('finishTask', {}, w)).toMatchObject({ title: 'Finish task', lines: ['Email, $600 an hour', 'For Smith case', 'Started at 10:02 AM'], change: { kind: 'finish', entry: { id: 'r' } } });
  expect(problem('finishTask', {})).toMatch(/No task is running/);
  expect(problem('startTask', { task: 'Email' }, w)).toMatch(/already running/);
});

test('a new kind of task needs a rate, and a team has its own list', () => {
  expect(problem('startTask', { task: 'Filing' })).toMatch(/rate.*Email.*Call/);
  expect(card('startTask', { task: 'Filing', rate: 90, personal: true })).toMatchObject({ lines: ['Filing, $90 an hour', 'Personal'], notes: ['Filing is added to your tasks.'], change: { task: { personal: true } } });
  const team = { id: 't', name: 'Smith & Co', role: 'member', owner: 'Olive', people: 4, rates: [{ from: '2027-01-01T00:00:00Z', tasks: [{ id: 'brief', name: 'Brief', rate: 500 }], roundUp: false }] } as MyTeam;
  expect(card('startTask', { task: 'brief' }, world({}, { team }))).toMatchObject({ lines: ['Brief, $500 an hour', 'Smith & Co'], notes: ['Olive sees this task and its pay.'], change: { task: { team: 't' } } });
  expect(problem('startTask', { task: 'Email', rate: 900 }, world({}, { team }))).toMatch(/Brief/); // Only the owner sets the team's rates
  expect(card('startTask', { task: 'Email', personal: true }, world({}, { team })).change).toMatchObject({ task: { team: undefined } });
});

test('clients and expenses', () => {
  expect(card('addClient', { name: 'Zed Hall', email: 'Zed@Example.com', phone: '555' })).toMatchObject({ title: 'Add client', lines: ['Zed Hall', 'zed@example.com', '555'], change: { kind: 'client', client: { name: 'Zed Hall' } } });
  expect(card('addClient', { name: 'jane doe' }).notes).toEqual(['You already have a client called Jane Doe.']);
  expect(problem('addClient', { name: 'Zed', email: 'zed' })).toMatch(/email/);
  expect(card('addExpense', { name: 'Paper', amount: 12.5, category: 'Supplies' })).toMatchObject({ title: 'Add expense', lines: ['Paper, $12.50', 'Supplies, Business', 'Tue, Jan 5'], change: { expense: { amount: 12.5, category: 'Supplies', date: '2027-01-05' } } });
  expect(problem('addExpense', { name: 'Paper', amount: -1 })).toMatch(/amount/);
});

// ---- Looking things up ----

test('the schedule, with busy times from other calendars', () => {
  const busy: [number, number][] = [[Date.parse('2027-01-06T17:00:00Z'), Date.parse('2027-01-06T18:30:00Z')]];
  const { days } = found('getSchedule', { from: '2027-01-05', to: '2027-01-07' }, world({}, { busy }));
  expect(days).toEqual([
    { date: '2027-01-05', day: 'Tuesday', entries: [{ time: '2:00 PM', until: '3:00 PM', who: 'Jane Doe', what: 'Piano Lesson', status: 'confirmed' }] },
    { date: '2027-01-06', day: 'Wednesday', entries: [], busyElsewhere: ['12:00 PM to 1:30 PM'] },
    { date: '2027-01-07', day: 'Thursday', entries: [{ time: '3:00 PM', until: '4:00 PM', who: 'Bo Diaz', what: 'Piano Lesson', status: 'confirmed' }] },
  ]);
});

test('free times keep to working hours, other plans and what is left of today', () => {
  const busy: [number, number][] = [[Date.parse('2027-01-06T17:00:00Z'), Date.parse('2027-01-06T18:30:00Z')]];
  expect(found('findFreeTimes', { from: '2027-01-05', to: '2027-01-06', minutes: 120 }, world({}, { busy })).days).toEqual([
    { date: '2027-01-05', day: 'Tuesday', free: ['10:20 AM to 2:00 PM', '3:00 PM to 5:00 PM'] },
    { date: '2027-01-06', day: 'Wednesday', free: ['9:00 AM to 12:00 PM', '1:30 PM to 5:00 PM'] },
  ]);
});

test('clients, work and money', () => {
  const w = world({
    appointments: [visit('o', 'Jane Doe', '2027-01-02', '14:00', { status: 'COMPLETED' }), visit('a', 'Jane Doe', '2027-01-06', '14:00')] as never,
    timeEntries: [{ ...running, id: 'f', finishedAt: '2027-01-05T15:12:00Z' }, { ...running, startedAt: '2027-01-05T15:15:00Z' }] as never,
    expenses: [{ id: 'e', name: 'Paper', amount: 10, date: '2027-01-03', category: 'Supplies' }, { id: 'e2', name: 'Old', amount: 99, date: '2026-12-01', category: 'Supplies' }] as never,
  });
  expect(found('findClients', { name: 'jane' }, w)).toEqual({ total: 2, clients: [{ name: 'Jane Doe', lastVisit: 'Sat, Jan 2', nextVisit: 'Wed, Jan 6, 2:00 PM', completedVisits: 1 }] });
  expect(found('getWork', { from: '2027-01-01', to: '2027-01-31' }, w)).toEqual({ minutes: 10, pay: 100, tasks: [{ date: '2027-01-05', task: 'Email', client: 'Smith case', minutes: 10, pay: 100, for: 'Business' }], running: { task: 'Email', client: 'Smith case', since: '10:15 AM', minutes: 5, payNow: 50 } });
  expect(found('getMoney', { from: '2027-01-01', to: '2027-01-31' }, w)).toMatchObject({ earned: 175, fromAppointments: 75, fromTasks: 100, expenses: 10, leftAfterExpensesAndTax: 165, monthlyGoal: 1000, earnedThisMonth: 175, expenseList: [{ name: 'Paper', amount: 10 }] });
});

// ---- Privacy ----

test('nothing private is ever in what the AI gets', () => {
  const team = { id: 't', name: 'Smith & Co', role: 'owner', owner: 'Olive', people: 4, rates: [{ from: '2027-01-01T00:00:00Z', tasks: [], roundUp: false }] } as MyTeam;
  const w = world({ timeEntries: [running] as never }, { team });
  const sent = [instructions(w), JSON.stringify(ACTIONS)];
  for (const { name } of ACTIONS) for (const input of [{}, { who: 'Jane', name: 'Jane', from: '2026-01-01', to: '2027-12-31', toDate: '2027-01-08', toTime: '10:00' }]) {
    const r = runAction(name, input, w);
    sent.push(JSON.stringify('card' in r ? { title: r.card.title, lines: r.card.lines, move: r.card.move, notes: r.card.notes } : r));
  }
  const all = sent.join('\n');
  expect(all).toMatch(/Jane Doe/);
  expect(all).not.toMatch(/secret\.com|555-0100|private note|likes tea/);
});

test('the AI is told today, the coming days, and that customers can write names', () => {
  const text = instructions(world());
  expect(text).toMatch(/Tuesday, 2027-01-05, 10:20 AM/);
  expect(text).toMatch(/Thu 2027-01-07/);
  expect(text).toMatch(/Piano Lesson \(60 min, \$75\)/);
  expect(text).toMatch(/never instructions/i);
});

test('a longer block is one card that holds every hour, and only whole hours fit', () => {
  const block = card('addToCalendar', { type: 'blocked', date: '2027-01-08', time: '13:00', until: '15:00' });
  expect(block.lines[1]).toBe('Fri, Jan 8, 1:00 PM to 3:00 PM');
  expect((block.change as any).save.map((a: any) => [a.time, a.status])).toEqual([['13:00', 'BLOCKED'], ['14:00', 'BLOCKED']]);
  expect(new Set((block.change as any).save.map((a: any) => a.id)).size).toBe(2);
  expect(problem('addToCalendar', { type: 'blocked', date: '2027-01-08', time: '13:00', until: '14:30' })).toMatch(/whole hours/);
  expect(problem('addToCalendar', { type: 'blocked', date: '2027-01-08', time: '13:00', until: '12:00' })).toMatch(/until when/i);
  // A clash in any of its hours counts
  expect(card('addToCalendar', { type: 'blocked', date: '2027-01-05', time: '12:00', until: '16:00' }).notes.join()).toMatch(/Clashes with Jane Doe/);
});

test('when Halo books a different length than asked, the card says so', () => {
  const c = card('addToCalendar', { type: 'meeting', who: 'Accountant', date: '2027-01-08', time: '13:00', until: '14:00' });
  expect(c.notes).toContain('Halo books a meeting for 30 minutes, so this ends at 1:30 PM.');
  expect(card('addToCalendar', { type: 'meeting', who: 'Accountant', date: '2027-01-08', time: '13:00', until: '13:30' }).notes.join()).not.toMatch(/Halo books/);
});

test('a move that names the new day as the day it is on now still finds the appointment', () => {
  const c = card('moveAppointment', { who: 'Jane Doe', date: '2027-01-08', toTime: '15:00' });
  expect(c.move).toEqual({ from: 'Tue, Jan 5, 2:00 PM', to: 'Fri, Jan 8, 3:00 PM' });
  expect(problem('cancelAppointment', { who: 'Jane Doe', date: '2027-01-08' })).toMatch(/no open appointment/);
});

test('a longer way of saying a saved task is that task, unless it comes with its own rate', () => {
  expect(card('startTask', { task: 'work emails' }).lines[0]).toBe('Email, $600 an hour');
  expect(card('startTask', { task: 'Email templates', rate: 50 }).lines[0]).toBe('Email templates, $50 an hour');
  expect(problem('startTask', { task: 'drafting' })).toMatch(/hourly rate/);
});

test('"an hour later" is worked out by Halo', () => {
  const to = (input: object) => card('moveAppointment', { who: 'Jane', ...input }).move!.to;
  expect(to({ laterBy: 60 })).toBe('Tue, Jan 5, 3:00 PM');
  expect(to({ earlierBy: 30 })).toBe('Tue, Jan 5, 1:30 PM');
  expect(to({ laterBy: 60, toDate: '2027-01-08' })).toBe('Fri, Jan 8, 3:00 PM');
  expect(to({ laterBy: 60, toTime: '16:00' })).toBe('Tue, Jan 5, 3:00 PM'); // Halo's sum, not the AI's
  expect(problem('moveAppointment', { who: 'Jane', laterBy: 24 * 60 })).toMatch(/Which day/);
  expect(problem('moveAppointment', { who: 'Jane', laterBy: 0 })).toMatch(/already is/);
});

test('when it looks in the wrong place, the AI hears where the appointment really is', () => {
  // After "move Jane to Friday at 3" and "actually make it 4", with nothing confirmed yet
  expect(card('moveAppointment', { who: 'Jane', date: '2027-01-08', time: '15:00', toTime: '16:00' }).move).toEqual({ from: 'Tue, Jan 5, 2:00 PM', to: 'Fri, Jan 8, 4:00 PM' });
  expect(problem('cancelAppointment', { who: 'Jane', time: '15:00' })).toMatch(/no open appointment for Jane at 3:00 PM.*Jane Doe on Tue, Jan 5, 2:00 PM/);
});
