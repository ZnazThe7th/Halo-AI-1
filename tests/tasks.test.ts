import { expect, test } from 'vitest';
import { clockText, durationText, finishTask, minutesWorked, startTask, taskPay, withTimes } from '../shared/tasks';

const at = (time: string, day = '2027-01-05') => new Date(`${day}T${time.length === 5 ? `${time}:00` : time}`);
const entry = (start: string, finish?: string, o: object = {}) => ({ id: 'e', taskTypeId: 'email', task: 'Email', rate: 600, date: '2027-01-05', startedAt: at(start).toISOString(), ...(finish ? { finishedAt: at(finish).toISOString() } : {}), ...o }) as any;

test('pay follows the time worked, to the minute', () => {
  expect(taskPay(entry('09:00', '10:00'))).toBe(600);
  expect(taskPay(entry('09:00', '09:50'))).toBe(500);
  expect(taskPay(entry('09:00', '09:10'))).toBe(100);
  expect(taskPay(entry('09:00:00', '09:50:59'))).toBe(500);
  expect(taskPay(entry('09:00', '09:07', { rate: 95 }))).toBe(11.08);
});

test('rounding up goes to the next 6-minute step', () => {
  const minutes = (finish: string) => minutesWorked(entry('09:00', finish, { roundUp: true }));
  expect(['09:00:20', '09:01', '09:06', '09:07', '09:50', '10:00'].map(minutes)).toEqual([6, 6, 6, 12, 54, 60]);
  expect(taskPay(entry('09:00', '09:50', { roundUp: true }))).toBe(540);
});

test('a running task counts up to now, and a slow device clock never makes it negative', () => {
  expect(taskPay(entry('09:00'), at('09:30'))).toBe(300);
  expect(minutesWorked(entry('09:00'), at('08:55'))).toBe(0);
  expect(finishTask(entry('09:00'), at('08:55')).finishedAt).toBe(at('09:00').toISOString());
});

test('starting a task finishes the one that was running and copies the terms', () => {
  const type = { id: 'call', name: 'Call', rate: 300 };
  const list = startTask([entry('09:00')], { type, client: '  Smith case ', personal: true, roundUp: true }, at('10:00'));
  expect(list).toHaveLength(2);
  expect(list[0].finishedAt).toBe(at('10:00').toISOString());
  expect(list[1]).toMatchObject({ taskTypeId: 'call', task: 'Call', rate: 300, client: 'Smith case', personal: true, roundUp: true, date: '2027-01-05', startedAt: at('10:00').toISOString() });
  expect(list[1].finishedAt).toBeUndefined();
  type.rate = 1;
  expect(taskPay(list[1], at('11:00'))).toBe(300);
});

test('a business task without a client stores neither mark', () => {
  const [e] = startTask([], { type: { id: 'a', name: 'A', rate: 1 }, client: ' ' }, at('10:00'));
  expect(Object.keys(JSON.parse(JSON.stringify(e))).sort()).toEqual(['date', 'id', 'rate', 'startedAt', 'task', 'taskTypeId']);
});

test('times can be fixed', () => {
  const now = at('18:00');
  const fix = (e: any, t: object) => withTimes(e, { date: '2027-01-05', start: '09:00', finish: '09:30', ...t }, now) as any;
  expect(taskPay(fix(entry('09:00', '17:00'), {}).entry)).toBe(300);
  expect(fix(entry('09:00'), { finish: '' }).entry.finishedAt).toBeUndefined();
  expect(fix(entry('09:00', '10:00'), { date: '2027-01-04' }).entry).toMatchObject({ date: '2027-01-04', startedAt: at('09:00', '2027-01-04').toISOString(), finishedAt: at('09:30', '2027-01-04').toISOString() });
});

test('a task may run past midnight', () => {
  const r = withTimes(entry('09:00'), { date: '2027-01-04', start: '23:30', finish: '00:30' }, at('08:00')) as any;
  expect(r.entry.date).toBe('2027-01-04');
  expect(taskPay(r.entry)).toBe(600);
});

test('opening and saving without changing the times keeps the exact seconds', () => {
  const e = entry('09:00:40', '09:50:10');
  expect((withTimes(e, { date: '2027-01-05', start: '09:00', finish: '09:50' }, at('18:00')) as any).entry).toEqual(e);
});

test('times that make no sense are refused in plain words', () => {
  const error = (t: object) => (withTimes(entry('09:00', '10:00'), { date: '2027-01-05', start: '09:00', finish: '10:00', ...t }, at('10:30')) as any).error;
  expect(error({ start: '' })).toMatch(/start/i);
  expect(error({ date: '' })).toMatch(/date/i);
  expect(error({ finish: '11:00' })).toMatch(/hasn't happened yet/i);
  expect(error({ finish: '08:00' })).toMatch(/hasn't happened yet/i); // Would be tomorrow morning
  expect(error({ start: '12:00', finish: '' })).toMatch(/hasn't happened yet/i);
});

test('time in words and on the clock', () => {
  expect([0, 1, 50, 60, 65, 1500].map(durationText)).toEqual(['0 min', '1 min', '50 min', '1 h', '1 h 5 min', '25 h']);
  expect([0, 3_012_999, 36_000_000, 360_000_000, -5].map(clockText)).toEqual(['00:00:00', '00:50:12', '10:00:00', '100:00:00', '00:00:00']);
});
