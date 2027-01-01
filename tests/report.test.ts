import { expect, test } from 'vitest';
import { financialReport } from '../shared/report';
import { studio } from './support/halo';

const report = (o: object = {}) => financialReport({
  business: studio({ taxRate: 10 }) as any, today: '2027-01-05',
  appointments: [{ id: 'a', clientId: '', clientName: 'Jane Doe', serviceId: 'piano', date: '2027-01-02', time: '10:00', status: 'COMPLETED' }, { id: 'x', clientId: '', clientName: 'Not done', serviceId: 'piano', date: '2027-01-02', time: '11:00', status: 'CONFIRMED' }] as any[],
  bonusEntries: [{ id: 'b', description: 'Tip', amount: 20, date: '2027-01-04' }],
  expenses: [{ id: 'e', name: 'Strings', amount: 12.5, date: '2027-01-01', category: 'Supplies', personal: true }],
  timeEntries: [
    { id: 't', taskTypeId: 'x', task: 'Email', client: 'Smith, v. "Jones"', rate: 600, date: '2027-01-03', startedAt: '2027-01-03T15:00:00Z', finishedAt: '2027-01-03T15:50:00Z' },
    { id: 'r', taskTypeId: 'x', task: 'Still running', rate: 600, date: '2027-01-05', startedAt: '2027-01-05T15:00:00Z' },
  ],
  ...o,
}).split('\n');

test('the report lists finished work, tasks, bonuses and expenses by date, marked business or personal', () => {
  const lines = report();
  expect(lines.slice(lines.indexOf('Type,Date,Description,Category/Service,Business or personal,Amount') + 1)).toEqual([
    'Expense,2027-01-01,Strings,Supplies,Personal,-12.50',
    'Income,2027-01-02,Client: Jane Doe,Piano Lesson,Business,75.00',
    'Task,2027-01-03,"Email, Smith, v. ""Jones"", 50 min at $600/hour",Task,Business,500.00',
    'Bonus,2027-01-04,Tip,Bonus Income,Business,20.00',
  ]);
  expect(lines).toContain('Gross Revenue,,,,,595.00');
});

test('names typed by customers cannot run as spreadsheet formulas', () => {
  const lines = report({ appointments: [], timeEntries: [], expenses: [], bonusEntries: [{ id: 'b', description: '=HYPERLINK("http://x")', amount: 1, date: '2027-01-04' }] });
  expect(lines.at(-1)).toBe(`Bonus,2027-01-04,"'=HYPERLINK(""http://x"")",Bonus Income,Business,1.00`);
});
