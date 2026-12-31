import { expect, test } from 'vitest';
import { appointmentPrice, earnings } from '../shared/money';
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
  const r = earnings({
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
  const r = earnings({ business, appointments: [], bonusEntries: [], expenses: [{ id: 'a', name: '', amount: 45, date: '2026-12-01', category: 'Supplies' }], today: '2026-12-31' });
  expect(r).toMatchObject({ tax: 0, net: -45 });
});
