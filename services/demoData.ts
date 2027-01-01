/** Example data for people trying Halo without an account. */
import { toLocalDateStr } from '../constants';
import type { AccountData } from '../shared/merge';
import { DEMO_TEAM } from './demoTeam';
import { AppointmentStatus, type Appointment, type BonusEntry, type BusinessProfile, type Client, type Expense, type TimeEntry } from '../types';

export function demoAccount(): AccountData {
  const today = new Date();
  const todayStr = toLocalDateStr(today);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const tomorrowStr = toLocalDateStr(tomorrow);
  const dayAfter = new Date(today); dayAfter.setDate(today.getDate() + 2);
  const dayAfterStr = toLocalDateStr(dayAfter);
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  const yesterdayStr = toLocalDateStr(yesterday);
  const twoDaysAgo = new Date(today); twoDaysAgo.setDate(today.getDate() - 2);
  const twoDaysAgoStr = toLocalDateStr(twoDaysAgo);

  const demoProfile: BusinessProfile = {
    name: 'Harmony Studio',
    ownerName: 'Alex Rivera',
    email: 'demo@halo.app',
    category: 'Music Lessons',
    themePreference: 'dark',
    taxRate: 15,
    monthlyRevenueGoal: 5000,
    avatarUrl: '',
    workingHours: { start: '09:00', end: '18:00' },
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    services: [
      { id: 'svc-1', name: 'Piano Lesson', durationMin: 60, price: 75, description: '1-on-1 piano instruction', pricePerPerson: false },
      { id: 'svc-2', name: 'Guitar Lesson', durationMin: 45, price: 60, description: 'Acoustic & electric guitar', pricePerPerson: false },
      { id: 'svc-3', name: 'Group Workshop', durationMin: 90, price: 40, description: 'Group music workshop', pricePerPerson: true },
      { id: 'svc-4', name: 'Voice Coaching', durationMin: 60, price: 80, description: 'Vocal training & technique', pricePerPerson: false },
    ],
    taskTypes: [
      { id: 'task-1', name: 'Lesson planning', rate: 60 },
      { id: 'task-2', name: 'Email', rate: 45 },
    ],
  };

  const demoClients: Client[] = [
    { id: 'cl-1', name: 'Sarah Chen', email: 'sarah@email.com', phone: '555-0101', notes: ['Prefers afternoon slots', 'Working on Chopin pieces'], preferences: 'Classical piano', lastVisit: yesterdayStr },
    { id: 'cl-2', name: 'Marcus Johnson', email: 'marcus@email.com', phone: '555-0102', notes: ['Beginner level', 'Interested in blues'], preferences: 'Blues guitar', lastVisit: twoDaysAgoStr },
    { id: 'cl-3', name: 'Emily Park', email: 'emily@email.com', phone: '555-0103', notes: ['Advanced student', 'Preparing for recital'], preferences: 'Jazz piano', lastVisit: todayStr },
    { id: 'cl-4', name: 'James Wright', email: 'james@email.com', phone: '555-0104', notes: ['New student'], preferences: 'Rock guitar', lastVisit: null },
    { id: 'cl-5', name: 'Olivia Martinez', email: 'olivia@email.com', phone: '555-0105', notes: ['Voice & piano combo', 'Musical theater focus'], preferences: 'Broadway repertoire', lastVisit: yesterdayStr },
  ];

  const demoAppointments: Appointment[] = [
    // Past completed appointments
    { id: 'apt-1', clientId: 'cl-1', clientName: 'Sarah Chen', serviceId: 'svc-1', date: twoDaysAgoStr, time: '10:00', status: AppointmentStatus.COMPLETED },
    { id: 'apt-2', clientId: 'cl-2', clientName: 'Marcus Johnson', serviceId: 'svc-2', date: twoDaysAgoStr, time: '14:00', status: AppointmentStatus.COMPLETED },
    { id: 'apt-3', clientId: 'cl-5', clientName: 'Olivia Martinez', serviceId: 'svc-4', date: yesterdayStr, time: '11:00', status: AppointmentStatus.COMPLETED },
    { id: 'apt-4', clientId: 'cl-3', clientName: 'Emily Park', serviceId: 'svc-1', date: yesterdayStr, time: '15:00', status: AppointmentStatus.COMPLETED },
    // Today's appointments
    { id: 'apt-5', clientId: 'cl-1', clientName: 'Sarah Chen', serviceId: 'svc-1', date: todayStr, time: '09:00', status: AppointmentStatus.CONFIRMED },
    { id: 'apt-6', clientId: 'cl-3', clientName: 'Emily Park', serviceId: 'svc-1', date: todayStr, time: '11:00', status: AppointmentStatus.CONFIRMED },
    { id: 'apt-7', clientId: 'cl-2', clientName: 'Marcus Johnson', serviceId: 'svc-2', date: todayStr, time: '14:00', status: AppointmentStatus.PENDING },
    { id: 'apt-8', clientId: 'cl-5', clientName: 'Olivia Martinez', serviceId: 'svc-4', date: todayStr, time: '16:00', status: AppointmentStatus.CONFIRMED },
    // A meeting event type
    { id: 'apt-9', clientId: '', clientName: 'Staff sync-up', serviceId: 'EVENT', date: todayStr, time: '13:00', status: AppointmentStatus.CONFIRMED, eventType: 'MEETING' },
    // Tomorrow
    { id: 'apt-10', clientId: 'cl-4', clientName: 'James Wright', serviceId: 'svc-2', date: tomorrowStr, time: '10:00', status: AppointmentStatus.CONFIRMED, notes: 'First lesson — intro assessment' },
    { id: 'apt-11', clientId: 'cl-1', clientName: 'Sarah Chen', serviceId: 'svc-1', date: tomorrowStr, time: '14:00', status: AppointmentStatus.CONFIRMED, recurrence: { frequency: 'WEEKLY', interval: 1 } },
    // Group workshop
    { id: 'apt-12', clientId: 'cl-3', clientName: 'Emily Park', clientIds: ['cl-3', 'cl-5'], clientNames: ['Emily Park', 'Olivia Martinez'], serviceId: 'svc-3', date: dayAfterStr, time: '10:00', status: AppointmentStatus.CONFIRMED, numberOfPeople: 2 },
    // Task
    { id: 'apt-13', clientId: '', clientName: 'Order new sheet music', serviceId: 'EVENT', date: tomorrowStr, time: '09:00', status: AppointmentStatus.CONFIRMED, eventType: 'TASK' },
    // Blocked time
    { id: 'apt-14', clientId: '', clientName: '', serviceId: 'svc-1', date: dayAfterStr, time: '12:00', status: AppointmentStatus.BLOCKED, notes: 'Lunch break' },
  ];

  const demoExpenses: Expense[] = [
    { id: 'exp-1', name: 'Sheet Music Bundle', amount: 45, date: twoDaysAgoStr, category: 'Supplies', team: DEMO_TEAM.id },
    { id: 'exp-2', name: 'Piano Tuning', amount: 120, date: yesterdayStr, category: 'Other', team: DEMO_TEAM.id },
    { id: 'exp-3', name: 'Studio Rent', amount: 800, date: todayStr, category: 'Rent', team: DEMO_TEAM.id },
    { id: 'exp-4', name: 'Facebook Ads', amount: 50, date: todayStr, category: 'Marketing', team: DEMO_TEAM.id },
  ];

  const demoBonusEntries: BonusEntry[] = [
    { id: 'bon-1', description: 'Tip from Sarah', amount: 20, date: yesterdayStr },
  ];

  const worked = (date: string, start: string, minutes: number): Pick<TimeEntry, 'date' | 'startedAt' | 'finishedAt'> => {
    const from = new Date(`${date}T${start}`);
    return { date, startedAt: from.toISOString(), finishedAt: new Date(from.getTime() + minutes * 60_000).toISOString() };
  };
  const demoTasks: TimeEntry[] = [
    { id: 'work-1', taskTypeId: 'task-1', task: 'Lesson planning', rate: 60, client: 'Emily Park', team: DEMO_TEAM.id, ...worked(twoDaysAgoStr, '08:00', 50) },
    { id: 'work-2', taskTypeId: 'task-2', task: 'Email', rate: 45, personal: true, ...worked(yesterdayStr, '08:30', 20) },
  ];

  return { businessProfile: demoProfile, clients: demoClients, appointments: demoAppointments, expenses: demoExpenses, ratings: [], bonusEntries: demoBonusEntries, timeEntries: demoTasks };
}
