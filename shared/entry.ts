/** Turns what the owner typed into a calendar entry. */
import { AppointmentStatus, type Appointment, type EventType, type Service } from '../types.js';

export type EntryType = EventType | 'BLOCK';

export const entryOf = (appt: Appointment): EntryType => (appt.status === AppointmentStatus.BLOCKED ? 'BLOCK' : appt.eventType ?? 'APPOINTMENT');

export const newEntry = (date: string, services: Service[], time = '09:00'): Appointment => ({
  id: crypto.randomUUID(), clientId: '', clientName: '', serviceId: services[0]?.id ?? '', date, time,
  status: AppointmentStatus.CONFIRMED, eventType: 'APPOINTMENT', numberOfPeople: services[0]?.pricePerPerson ? 1 : undefined,
});

const temporaryId = () => `temp_${crypto.randomUUID()}`;

/** Returns the entry to store, or what is missing in words for the owner. */
export function applyEntry(draft: Appointment, type: EntryType, services: Service[]): { appt: Appointment } | { error: string } {
  const typed = draft.clientName.trim();
  const fallback = type === 'TASK' ? draft.notes?.trim() : type === 'BLOCK' ? 'Blocked time' : '';
  const name = typed || fallback;
  if (!name) {
    return { error: { APPOINTMENT: "Enter the client's name.", MEETING: 'Enter who the meeting is with.', INTERVIEW: "Enter who you're interviewing.", TASK: 'Describe the task.', BLOCK: '' }[type] };
  }
  if (!draft.date || !draft.time) return { error: 'Choose a date and time.' };

  const recurrence = draft.recurrence && { ...draft.recurrence, endDate: draft.recurrence.endDate || undefined };
  const entry = { ...draft, clientName: name, recurrence };
  if (type === 'BLOCK') {
    return { appt: { ...entry, status: AppointmentStatus.BLOCKED, serviceId: 'BLOCK', eventType: undefined, numberOfPeople: undefined, clientId: 'BLOCK', clientIds: ['BLOCK'], clientNames: [name] } };
  }
  const status = entry.status === AppointmentStatus.BLOCKED ? AppointmentStatus.CONFIRMED : entry.status;
  if (type !== 'APPOINTMENT') {
    const clientId = type === 'TASK' ? 'TASK' : draft.clientId || temporaryId();
    return { appt: { ...entry, status, serviceId: 'EVENT', eventType: type, numberOfPeople: undefined, clientId, clientIds: [clientId], clientNames: [name] } };
  }

  const service = services.find((s) => s.id === draft.serviceId) ?? services[0];
  if (!service) return { error: 'Add a service in Settings first.' };
  // The form edits the first person. Anyone else in the group stays as they are.
  const names = [name, ...(draft.clientNames ?? []).slice(1)];
  const people = service.pricePerPerson ? Math.max(1, draft.numberOfPeople ?? names.length) : undefined;
  const size = people ?? names.length;
  const known = draft.clientIds?.length ? draft.clientIds : draft.clientId ? [draft.clientId] : [];
  const clientIds = Array.from({ length: size }, (_, i) => known[i] ?? temporaryId());
  return {
    appt: {
      ...entry, status, serviceId: service.id, eventType: 'APPOINTMENT', numberOfPeople: people,
      clientId: clientIds[0], clientIds, clientNames: Array.from({ length: size }, (_, i) => names[i] ?? `Client ${i + 1}`),
    },
  };
}
