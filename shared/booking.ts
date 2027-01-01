/** Booking rules shared by the server, which enforces them, and the demo, which only runs in the browser. */
import type { Appointment, BusinessProfile, Client } from '../types.js';
import type { AccountData } from './merge.js';
import { availableSlots, zonedNow, type SlotQuery } from './scheduling.js';

const MAX_PEOPLE = 20;
const MAX_NAME = 100;
const MAX_PHONE = 40;

export interface Person { name: string; email: string; phone: string }
export interface BookingRequest { serviceId: string; date: string; time: string; people: Person[] }
export interface PublicService { id: string; name: string; durationMin: number; price: number; description: string; pricePerPerson: boolean }
export interface PublicBusiness { name: string; category: string; timezone: string; today: string; services: PublicService[] }

/** Its message is written for the customer. */
export class BookingError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Longer values keep one extra character, so callers can tell they were too long. */
export const cleanText = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max + 1) : '');
export const isEmail = (value: string): boolean => value.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value);

/** Everything a customer may see. Never add client, money or owner details here. */
export function publicBusiness(b: BusinessProfile, now: Date): PublicBusiness {
  const timezone = b.timezone || 'UTC';
  return {
    name: b.name, category: b.category, timezone, today: zonedNow(now, timezone).date,
    services: b.services.map(({ id, name, durationMin, price, description, pricePerPerson }) => ({ id, name, durationMin, price, description, pricePerPerson: !!pricePerPerson })),
  };
}

export function findService(business: BusinessProfile, serviceId: unknown) {
  const service = business.services.find((s) => s.id === serviceId);
  if (!service) throw new BookingError(400, 'Choose a service.');
  return service;
}

function readPeople(value: unknown, allowGroup: boolean): Person[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_PEOPLE) throw new BookingError(400, 'Tell us who is coming.');
  if (value.length > 1 && !allowGroup) throw new BookingError(400, 'This service is for one person.');
  return value.map((p, i) => {
    const person = { name: cleanText(p?.name, MAX_NAME), email: cleanText(p?.email, 254).toLowerCase(), phone: cleanText(p?.phone, MAX_PHONE) };
    if (!person.name || person.name.length > MAX_NAME) throw new BookingError(400, 'Enter a name for each person.');
    if (person.phone.length > MAX_PHONE) throw new BookingError(400, 'Check the phone number.');
    if ((i === 0 || person.email) && !isEmail(person.email)) throw new BookingError(400, 'Enter a valid email address.');
    return person;
  });
}

/** Returns the account with the booking added last, or throws a BookingError. `busy` is from the owner's other calendars. */
export function addBooking(data: AccountData, business: BusinessProfile, request: Partial<Record<keyof BookingRequest, unknown>>, now: Date, busy?: SlotQuery['busy']): AccountData {
  const service = findService(business, request.serviceId);
  const people = readPeople(request.people, !!service.pricePerPerson);
  const date = String(request.date);
  const time = String(request.time);
  if (!availableSlots({ business, appointments: data.appointments, service, date, now, busy }).includes(time)) {
    throw new BookingError(409, 'That time was just taken or is no longer available. Please pick another.');
  }

  const clients = [...data.clients];
  const ids = people.map((p) => {
    const known = p.email && clients.find((c) => c.email?.toLowerCase().trim() === p.email);
    if (known) return known.id;
    const added: Client = { id: crypto.randomUUID(), ...p, notes: [], preferences: '', lastVisit: null };
    clients.push(added);
    return added.id;
  });
  const appointment: Appointment = {
    id: crypto.randomUUID(), clientId: ids[0], clientName: people[0].name, clientIds: ids, clientNames: people.map((p) => p.name),
    serviceId: service.id, date, time, status: 'CONFIRMED' as Appointment['status'], source: 'ONLINE', createdAt: now.toISOString(),
    ...(service.pricePerPerson ? { numberOfPeople: people.length } : {}),
  };
  return { ...data, clients, appointments: [...data.appointments, appointment] };
}
