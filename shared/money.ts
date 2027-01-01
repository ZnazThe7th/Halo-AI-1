/** The only place Halo works out money. Every screen, report and email uses these numbers. */
import type { Appointment, BonusEntry, BusinessProfile, Expense, Service, TimeEntry } from '../types.js';
import { isRunning, taskPay } from './tasks.js';

export const DEDUCTIBLE_CATEGORIES = ['Supplies', 'Rent', 'Marketing'];

const isCompleted = (a: Appointment) => a.status === 'COMPLETED';
const sum = (amounts: number[]) => Math.round(amounts.reduce((t, n) => t + n, 0) * 100) / 100;

/** A price edited by hand wins, including zero. */
export function appointmentPrice(appt: Appointment, services: Service[]): number {
  if (appt.overridePrice !== undefined && appt.overridePrice !== null) return appt.overridePrice;
  const service = services.find((s) => s.id === appt.serviceId);
  if (!service) return 0;
  if (!service.pricePerPerson) return service.price;
  return service.price * (appt.numberOfPeople || appt.clientIds?.length || appt.clientNames?.length || 1);
}

export const SIDES = ['Everything', 'Business', 'Personal'] as const;
export type Side = (typeof SIDES)[number];
type Money = Pick<EarningsInput, 'appointments' | 'bonusEntries' | 'expenses' | 'timeEntries'>;

/** One side's money. Appointments, bonuses and anything not marked belong to the business. */
export function onSide(side: Side, m: Money): Money {
  if (side === 'Everything') return m;
  const personal = side === 'Personal';
  const mine = (x: { personal?: boolean }) => !!x.personal === personal;
  return {
    appointments: personal ? [] : m.appointments, bonusEntries: personal ? [] : m.bonusEntries,
    expenses: m.expenses.filter(mine), timeEntries: m.timeEntries.filter(mine),
  };
}

export interface EarningsInput {
  business: BusinessProfile;
  appointments: Appointment[];
  bonusEntries: BonusEntry[];
  expenses: Expense[];
  timeEntries: TimeEntry[];
  /** YYYY-MM-DD in the business's own time zone. */
  today: string;
  deductible?: string[];
}

export function earnings({ business, appointments, bonusEntries, expenses, timeEntries, today, deductible = DEDUCTIBLE_CATEGORIES }: EarningsInput) {
  const completed = appointments.filter(isCompleted);
  const tasks = timeEntries.filter((t) => !isRunning(t));
  const income = [
    ...completed.map((a) => ({ date: a.date, amount: appointmentPrice(a, business.services) })),
    ...tasks.map((t) => ({ date: t.date, amount: taskPay(t) })),
    ...bonusEntries,
  ];
  const incomeWhere = (test: (date: string) => boolean) => sum(income.filter((i) => test(i.date)).map((i) => i.amount));

  const gross = incomeWhere(() => true);
  const spent = sum(expenses.map((e) => e.amount));
  const writeOffs = sum(expenses.filter((e) => !e.personal && deductible.includes(e.category)).map((e) => e.amount));
  const tax = sum([Math.max(0, gross - writeOffs) * (business.taxRate / 100)]);
  return {
    gross,
    month: incomeWhere((d) => d.slice(0, 7) === today.slice(0, 7)),
    today: incomeWhere((d) => d === today),
    bonuses: sum(bonusEntries.map((b) => b.amount)),
    completedCount: completed.length,
    taskCount: tasks.length,
    expenses: spent,
    writeOffs,
    tax,
    net: sum([gross, -spent, -tax]),
  };
}
