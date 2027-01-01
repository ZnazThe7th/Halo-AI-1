/** An example team for people trying Halo without an account. It counts what they clock, and saves nothing. */
import { toLocalDateStr } from '../constants';
import { teamMonth, sharedWork, type TeamPerson, type MyTeam, type SharedWork } from '../shared/team';
import { taskPay } from '../shared/tasks';
import type { Expense, TimeEntry } from '../types';
import type { ApiResponse, TeamSource } from './apiService';

const TASKS = [{ id: 'task-1', name: 'Lesson planning', rate: 60 }, { id: 'task-2', name: 'Email', rate: 45 }];
export const DEMO_TEAM: MyTeam = {
  id: 'demo', name: 'Harmony Studio', role: 'owner', owner: 'Alex Rivera', people: 3, rates: [{ from: '2020-01-01T00:00:00.000Z', tasks: TASKS, roundUp: false }],
};

function example(who: string, work: [task: number, client: string, start: string, minutes: number, daysAgo: number][], expenses: [string, number][]): SharedWork {
  const day = (ago: number) => { const d = new Date(); d.setDate(d.getDate() - ago); return toLocalDateStr(d); };
  return {
    tasks: work.map(([n, client, start, minutes, ago], i) => {
      const from = new Date(`${day(ago)}T${start}`);
      const times = { startedAt: from.toISOString(), finishedAt: new Date(from.getTime() + minutes * 60_000).toISOString() };
      const entry = { id: `${who}-${i}`, taskTypeId: TASKS[n].id, task: TASKS[n].name, rate: TASKS[n].rate, client, date: day(ago), ...times };
      return { id: entry.id, task: entry.task, client, date: entry.date, ...times, minutes, amount: taskPay(entry) };
    }),
    expenses: expenses.map(([name, amount], i) => ({ id: `${who}-e${i}`, name, category: 'Supplies', date: day(0), amount })),
  };
}

const notHere = async <T,>(): Promise<ApiResponse<T>> => ({ status: 400, error: 'This is the demo. Sign in to start a team of your own.' });

export function demoTeam(own: { timeEntries: TimeEntry[]; expenses: Expense[] }): TeamSource {
  const people: TeamPerson[] = [
    { email: 'demo@halo.app', name: 'Alex Rivera', active: true, owner: true, work: sharedWork(own, DEMO_TEAM.id, DEMO_TEAM.rates) },
    { email: 'priya@example.com', name: 'Priya Shah', active: true, owner: false, work: example('priya', [[0, 'Sarah Chen', '08:00', 90, 0], [1, 'Recital parents', '10:00', 40, 1], [0, 'Spring recital', '13:00', 120, 2]], [['Printed scores', 38]]) },
    { email: 'tom@example.com', name: 'Tom Becker', active: true, owner: false, work: example('tom', [[1, 'New enquiries', '09:00', 60, 0], [0, 'Guitar group', '14:00', 75, 1]], []) },
  ];
  return {
    month: async (month) => ({ status: 200, data: { ...teamMonth(people, month), invites: [] } }),
    update: notHere, invite: notHere, cancelInvite: notHere, remove: notHere, leave: notHere, close: notHere,
  };
}
