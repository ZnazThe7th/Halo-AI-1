import { expect, test } from 'vitest';
import { appointmentPrice, earnings, onSide } from '../shared/money';
import { studio } from './support/halo';

const services = [
  { id: 'piano', name: 'Piano', durationMin: 60, price: 75, description: '' },
  { id: 'guitar', name: 'Guitar', durationMin: 45, price: 60, description: '' },
  { id: 'group', name: 'Group', durationMin: 90, price: 40, description: '', pricePerPerson: true },
];
const business = studio({ services, taxRate: 15 }) as any;
const appt = (o: object) => ({ id: 'a', clientId: '', clientName: '', serviceId: 'piano', date: '2026-12-10', time: '10:00', status: 'COMPLETED', ...o }) as any;

test('price: fixed, per person, and edited by hand', () => {
  expect(appointmentPrice(appt({}), services)).toBe(75);
  expect(appointmentPrice(appt({ serviceId: 'group', numberOfPeople: 3 }), services)).toBe(120);
  expect(appointmentPrice(appt({ serviceId: 'group', clientIds: ['1', '2'] }), services)).toBe(80);
  expect(appointmentPrice(appt({ overridePrice: 50 }), services)).toBe(50);
  expect(appointmentPrice(appt({ overridePrice: 0 }), services)).toBe(0);
  expect(appointmentPrice(appt({ serviceId: 'deleted' }), services)).toBe(0);
});

/**
 * Worked by hand:
 *   December: 75 + 60 (edited to 50) + 3 x 40 = 245, plus a 20 tip = 265
 *   November: 75. All time: 340
 *   Expenses: 45 + 100 rent + 30 other = 175, of which 145 is deductible
 *   Tax: 15% of (340 - 145) = 29.25. Net: 340 - 175 - 29.25 = 135.75
 */
test('earnings match the example worked by hand', () => {
  const r = earnings({ timeEntries: [],
    business,
    appointments: [
      appt({ id: '1' }),
      appt({ id: '2', serviceId: 'guitar', overridePrice: 50 }),
      appt({ id: '3', serviceId: 'group', numberOfPeople: 3, date: '2026-12-31' }),
      appt({ id: '4', date: '2026-11-30' }),
      appt({ id: '5', status: 'CONFIRMED' }),
      appt({ id: '6', status: 'CANCELLED' }),
    ],
    bonusEntries: [{ id: 't', description: 'Tip', amount: 20, date: '2026-12-31' }],
    expenses: [
      { id: 'a', name: '', amount: 45, date: '2026-12-01', category: 'Supplies' },
      { id: 'b', name: '', amount: 100, date: '2026-12-01', category: 'Rent' },
      { id: 'c', name: '', amount: 30, date: '2026-12-01', category: 'Other' },
    ],
    today: '2026-12-31',
  });
  expect(r).toMatchObject({
    gross: 340, month: 265, today: 140, bonuses: 20, completedCount: 4,
    expenses: 175, writeOffs: 145, tax: 29.25, net: 135.75,
  });
});

test('tax is never negative', () => {
  const r = earnings({ business, appointments: [], bonusEntries: [], timeEntries: [], expenses: [{ id: 'a', name: '', amount: 45, date: '2026-12-01', category: 'Supplies' }], today: '2026-12-31' });
  expect(r).toMatchObject({ tax: 0, net: -45 });
});

/** Worked by hand: $600 an hour for 50 minutes is $500, and $300 an hour for 20 minutes is $100. */
const worked = (date: string, minutes: number, rate: number, o: object = {}) => ({ id: date + minutes, taskTypeId: 't', task: 'Email', rate, date, startedAt: `${date}T15:00:00Z`, finishedAt: new Date(Date.parse(`${date}T15:00:00Z`) + minutes * 60_000).toISOString(), ...o }) as any;
const tasks = [worked('2026-12-10', 50, 600), worked('2026-11-30', 20, 300, { personal: true }), worked('2026-12-10', 30, 600, { finishedAt: undefined })];

test('finished tasks count as earnings on their day, and a running one does not yet', () => {
  const r = earnings({ business, appointments: [appt({})], bonusEntries: [], expenses: [], timeEntries: tasks, today: '2026-12-10' });
  expect(r).toMatchObject({ gross: 675, month: 575, today: 575, taskCount: 2, completedCount: 1, tax: 101.25, net: 573.75 });
});

test('the business and personal sides add up to everything', () => {
  const expenses = [{ id: 'a', name: '', amount: 40, date: '2026-12-10', category: 'Supplies' }, { id: 'b', name: '', amount: 30, date: '2026-12-10', category: 'Supplies', personal: true }] as any[];
  const all = { appointments: [appt({})], bonusEntries: [{ id: 'b', description: 'Tip', amount: 20, date: '2026-12-10' }], expenses, timeEntries: tasks };
  const total = (side: 'Everything' | 'Business' | 'Personal') => { const r = earnings({ business, ...onSide(side, all), today: '2026-12-10' }); return [r.gross, r.expenses, r.writeOffs]; };
  expect(total('Business')).toEqual([595, 40, 40]);
  expect(total('Personal')).toEqual([100, 30, 0]); // A personal expense is not a tax write-off
  expect(total('Everything')).toEqual([695, 70, 40]);
});
