import React, { useState } from 'react';
import { applyEntry, entryOf, type EntryType } from '../services/entry';
import { formatMoney } from '../constants';
import { AppointmentStatus, type Appointment, type RecurrenceRule, type Service } from '../types';

const TYPES: { type: EntryType; name: string; who: string; hint: string }[] = [
  { type: 'APPOINTMENT', name: 'Appointment', who: 'Client name', hint: '' },
  { type: 'MEETING', name: 'Meeting', who: 'Who with', hint: 'Agenda, place or call link' },
  { type: 'INTERVIEW', name: 'Interview', who: 'Who with', hint: 'Role, questions to ask' },
  { type: 'TASK', name: 'Task', who: 'What to do', hint: 'Any details' },
  { type: 'BLOCK', name: 'Blocked time', who: 'Reason', hint: '' },
];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface EntryFormProps {
  entry: Appointment;
  isNew: boolean;
  services: Service[];
  onSave: (appt: Appointment) => void;
  onCancel: () => void;
}

/** Adds or changes anything on the calendar. */
const EntryForm: React.FC<EntryFormProps> = ({ entry, isNew, services, onSave, onCancel }) => {
  const [draft, setDraft] = useState(entry);
  const [type, setType] = useState<EntryType>(entryOf(entry));
  const [error, setError] = useState('');
  const change = (next: Partial<Appointment>) => { setError(''); setDraft((d) => ({ ...d, ...next })); };
  const kind = TYPES.find((t) => t.type === type)!;
  const service = services.find((s) => s.id === draft.serviceId);
  const rule = draft.recurrence;
  const changeRule = (next: Partial<RecurrenceRule>) => change({ recurrence: { ...rule!, ...next } });
  const weekday = () => new Date(`${draft.date}T12:00:00`).getDay() || 0;

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const result = applyEntry(draft, type, services);
    if ('error' in result) setError(result.error); else onSave(result.appt);
  };
  const toggleDay = (day: number) => {
    const chosen = rule!.daysOfWeek ?? [];
    const next = chosen.includes(day) ? chosen.filter((d) => d !== day) : [...chosen, day].sort();
    if (next.length) changeRule({ daysOfWeek: next }); // A weekly repeat needs at least one day
  };

  return (
    <form onSubmit={save} noValidate className="space-y-5">
      {isNew && (
        <fieldset className="min-w-0">
          <legend className="label">Type</legend>
          <div className="flex flex-wrap gap-2">
            {TYPES.map((t) => (
              <label key={t.type} className="choice min-h-[44px] px-4 text-[0.9375rem] cursor-pointer">
                <input type="radio" name="type" className="sr-only" checked={type === t.type} onChange={() => { setError(''); setType(t.type); }} />{t.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div>
        <label htmlFor="entry-name" className="label">{kind.who}</label>
        <input id="entry-name" type="text" autoComplete="off" className="input" value={draft.clientName} onChange={(e) => change({ clientName: e.target.value })} />
      </div>

      {type === 'APPOINTMENT' && (
        <div>
          <label htmlFor="entry-service" className="label">Service</label>
          <select id="entry-service" className="input" value={draft.serviceId} onChange={(e) => change({ serviceId: e.target.value })}>
            {!service && <option value={draft.serviceId}>Choose a service</option>}
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}, {formatMoney(s.price)}{s.pricePerPerson ? ' per person' : ''}</option>)}
          </select>
        </div>
      )}
      {type === 'APPOINTMENT' && service?.pricePerPerson && (
        <div>
          <label htmlFor="entry-people" className="label">Number of people</label>
          <input id="entry-people" type="number" inputMode="numeric" min="1" className="input" value={draft.numberOfPeople || ''} onChange={(e) => change({ numberOfPeople: parseInt(e.target.value, 10) || undefined })} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <label htmlFor="entry-date" className="label">Date</label>
          <input id="entry-date" type="date" className="input px-3" value={draft.date} onChange={(e) => change({ date: e.target.value })} />
        </div>
        <div className="min-w-0">
          <label htmlFor="entry-time" className="label">Time</label>
          <input id="entry-time" type="time" className="input px-3" value={draft.time} onChange={(e) => change({ time: e.target.value })} />
        </div>
      </div>

      {!isNew && type !== 'BLOCK' && (
        <div>
          <label htmlFor="entry-status" className="label">Status</label>
          <select id="entry-status" className="input" value={draft.status} onChange={(e) => change({ status: e.target.value as AppointmentStatus })}>
            <option value={AppointmentStatus.CONFIRMED}>Confirmed</option>
            <option value={AppointmentStatus.PENDING}>Not confirmed yet</option>
            {/* One visit of a repeat is completed or cancelled from its own menu, not here, where it would end them all. */}
            {!rule && <option value={AppointmentStatus.COMPLETED}>Completed</option>}
            {!rule && <option value={AppointmentStatus.CANCELLED}>Cancelled</option>}
          </select>
        </div>
      )}

      {type !== 'APPOINTMENT' && type !== 'BLOCK' && (
        <div>
          <label htmlFor="entry-notes" className="label">Notes<span className="text-dim font-normal"> (optional)</span></label>
          <textarea id="entry-notes" rows={3} className="input resize-none" placeholder={kind.hint} value={draft.notes ?? ''} onChange={(e) => change({ notes: e.target.value })} />
        </div>
      )}

      <label className="flex items-center justify-between min-h-[44px] font-medium cursor-pointer">
        Repeats
        <input type="checkbox" role="switch" className="switch" checked={!!rule} onChange={() => change({ recurrence: rule ? undefined : { frequency: 'WEEKLY', interval: 1, daysOfWeek: [weekday()] } })} />
      </label>
      {rule && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="entry-frequency" className="label">How often</label>
              <select id="entry-frequency" className="input" value={rule.frequency} onChange={(e) => changeRule(e.target.value === 'WEEKLY' ? { frequency: 'WEEKLY', daysOfWeek: [weekday()] } : { frequency: 'MONTHLY', daysOfWeek: undefined })}>
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
              </select>
            </div>
            <div>
              <label htmlFor="entry-interval" className="label">Every ... {rule.frequency === 'WEEKLY' ? 'weeks' : 'months'}</label>
              <input id="entry-interval" type="number" inputMode="numeric" min="1" className="input" value={rule.interval || ''} onChange={(e) => changeRule({ interval: parseInt(e.target.value, 10) || 0 })} />
            </div>
          </div>
          {rule.frequency === 'WEEKLY' && (
            <div role="group" aria-label="Days it repeats on" className="grid grid-cols-7 gap-1">
              {DAYS.map((day, i) => <button key={day} type="button" aria-label={day} aria-pressed={!!rule.daysOfWeek?.includes(i)} onClick={() => toggleDay(i)} className="choice min-h-[44px] min-w-0 text-[0.9375rem]">{day.slice(0, 2)}</button>)}
            </div>
          )}
          <div>
            <label htmlFor="entry-end" className="label">Until<span className="text-dim font-normal"> (optional)</span></label>
            <input id="entry-end" type="date" className="input" min={draft.date} value={rule.endDate ?? ''} onChange={(e) => changeRule({ endDate: e.target.value })} />
          </div>
          {!isNew && <p className="note">Your changes apply to every repeat.</p>}
        </div>
      )}

      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="flex gap-3 pt-2">
        <button type="button" onClick={onCancel} className="btn btn-quiet flex-1">Cancel</button>
        <button type="submit" className="btn flex-1">Save</button>
      </div>
    </form>
  );
};

export default EntryForm;
