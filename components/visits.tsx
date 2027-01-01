/** How one entry looks in a day's list, and everything the owner can do with it. Shared by Today and the calendar. */
import React, { useEffect, useRef, useState } from 'react';
import { Ban, Briefcase, CalendarPlus, CheckCircle, ClipboardList, Pencil, Trash2, Video, XCircle, type LucideIcon } from 'lucide-react';
import { formatMoney, formatTime, longDate } from '../constants';
import { newEntry } from '../services/entry';
import { settleVisit, type VisitState } from '../shared/day';
import { appointmentPrice } from '../shared/money';
import { durationOf } from '../shared/scheduling';
import { AppointmentStatus, type Appointment, type BusinessProfile } from '../types';
import { visitFile } from '../services/apiService';
import { ownerEvent } from '../shared/calendar';
import AddToCalendar from './AddToCalendar';
import Dialog from './Dialog';
import EntryForm from './EntryForm';
import HaloRing from './HaloRing';
import Menu, { type MenuItem } from './Menu';

export const clock = (time: string) => formatTime(time).replace(/ .*/, '');
export const isOpen = (a: Appointment) => a.status === AppointmentStatus.CONFIRMED || a.status === AppointmentStatus.PENDING;
/** What the owner would count as an appointment that day. */
export const countVisits = (list: Appointment[]) => {
  const n = list.filter((a) => a.status !== AppointmentStatus.BLOCKED && a.status !== AppointmentStatus.CANCELLED).length;
  return n === 0 ? 'No appointments' : `${n} appointment${n === 1 ? '' : 's'}`;
};

const KINDS: Record<string, { name: string; icon: LucideIcon }> = {
  MEETING: { name: 'Meeting', icon: Video }, INTERVIEW: { name: 'Interview', icon: Briefcase }, TASK: { name: 'Task', icon: ClipboardList },
};

/** The entry in words: who it is for, what it is and how long it takes. */
export function describe(appt: Appointment, business: BusinessProfile) {
  const minutes = durationOf(appt, business.services);
  if (appt.status === AppointmentStatus.BLOCKED) return { name: appt.clientName || appt.notes || 'Blocked time', what: 'Blocked', icon: Ban, minutes, price: null };
  const kind = appt.eventType && KINDS[appt.eventType];
  if (kind) return { name: appt.clientName || appt.notes || kind.name, what: kind.name, icon: kind.icon, minutes, price: null };
  const names = appt.clientNames && appt.clientNames.length > 1 ? appt.clientNames.join(', ') : appt.clientName;
  const service = business.services.find((s) => s.id === appt.serviceId);
  return { name: names || 'No name', what: service?.name ?? 'Service removed', icon: null, minutes, price: appointmentPrice(appt, business.services) };
}

interface RowProps {
  appt: Appointment;
  business: BusinessProfile;
  state?: VisitState;
  actions: VisitActions;
  /** Replaces the usual second line. */
  note?: React.ReactNode;
  complete?: 'main' | 'quiet';
  /** The larger card for what is happening now or next. */
  focus?: string;
  narrow?: boolean;
}

export const TIMELINE = 'grid grid-cols-[58px_21px_minmax(0,1fr)_auto] gap-x-2.5';
const RAIL = "relative self-stretch flex justify-center before:content-[''] before:absolute before:inset-y-0 before:left-[10px] before:w-px before:bg-rail";

export const VisitRow: React.FC<RowProps> = ({ appt, business, state = 'later', actions, note, complete, focus, narrow }) => {
  const d = describe(appt, business);
  const settled = state === 'done' || state === 'cancelled' || state === 'blocked';
  const ring = state === 'done' ? 'done' : state === 'next' || state === 'now' ? 'next' : 'todo';
  const button = complete && <button type="button" aria-label={`Complete ${d.name}`} onClick={() => actions.complete(appt)} className={`btn btn-small ${complete === 'quiet' ? 'btn-quiet' : ''}`}>Complete</button>;
  const Icon = d.icon;
  const line = note ?? (d.icon ? d.what : `${d.what}, ${d.minutes}\u00a0min`);
  const status = state === 'cancelled' ? 'Cancelled' : appt.status === AppointmentStatus.PENDING ? 'Not confirmed yet' : '';
  return (
    <li className={`${narrow ? 'grid grid-cols-[46px_21px_minmax(0,1fr)_auto] gap-x-2' : TIMELINE} items-center ${focus ? 'bg-raise rounded-[22px] -mx-3 px-3' : 'min-h-[68px]'}`}>
      <span className={`text-right tabular-nums text-[0.9375rem] ${focus ? 'self-start pt-5 font-bold' : 'font-medium'} ${settled ? 'text-dim' : ''}`}>{clock(appt.time)}<span className="sr-only">{formatTime(appt.time).slice(-3)}</span></span>
      <span className={`${RAIL} ${focus ? 'pt-[21px]' : 'items-center'}`}><span className={`relative h-[21px] rounded-full ${focus ? 'bg-raise' : 'bg-page'}`}><HaloRing state={ring} /></span></span>
      <div className={`min-w-0 ${focus ? 'py-3' : 'py-1.5'}`}>
        <button type="button" onClick={() => actions.show(appt)} className="row-text block w-full min-h-[44px] text-left rounded-lg">
          <span className={`block font-semibold break-words ${focus ? 'text-[1.375rem] leading-tight tracking-[-0.016em]' : 'leading-snug'} ${settled ? 'text-dim' : ''} ${state === 'cancelled' ? 'line-through' : ''}`}>{d.name}</span>
          <span className={`${focus ? 'text-dim' : 'note'} flex items-center gap-1.5 mt-0.5 tabular-nums`}>{Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}<span className="min-w-0 break-words">{line}{focus && d.price !== null && `, ${formatMoney(d.price)}`}</span></span>
          {status && <span className={`block text-[0.9375rem] leading-snug ${state === 'cancelled' ? 'text-dim' : 'text-warn'}`}>{status}</span>}
          {focus && <span className="block text-accent font-semibold mt-1">{focus}</span>}
        </button>
        {focus && button && <div className="mt-3 mb-1">{button}</div>}
      </div>
      <span className={`flex items-center ${focus ? 'self-start pt-2' : ''} -mr-2`}>{!focus && button}<Menu label={`Options for ${d.name}`} items={actions.menu(appt)} /></span>
    </li>
  );
};

export interface VisitActions {
  complete: (appt: Appointment) => void;
  show: (appt: Appointment) => void;
  add: (date: string, time?: string) => void;
  menu: (appt: Appointment) => MenuItem[];
  /** Put this once on the screen. It holds whichever window is open. */
  windows: React.ReactNode;
}

interface Handlers {
  business: BusinessProfile;
  appointments: Appointment[];
  onUpdate: (appt: Appointment) => void;
  onAdd: (appt: Appointment) => void;
  onRemove: (id: string) => void;
  /** Resolves to whether everything is on the server. Without an account there is no server to ask. */
  saveFirst?: () => Promise<boolean>;
}
type Open =
  | { kind: 'details'; appt: Appointment }
  | { kind: 'export'; appt: Appointment }
  | { kind: 'form'; appt: Appointment; isNew: boolean }
  | { kind: 'confirm'; title: string; text: string; yes: string; run: () => void };

export function useVisitActions({ business, appointments, onUpdate, onAdd, onRemove, saveFirst }: Handlers): VisitActions {
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const settle = (appt: Appointment, status: AppointmentStatus.COMPLETED | AppointmentStatus.CANCELLED) => {
    const r = settleVisit(appt, status);
    (r.isNew ? onAdd : onUpdate)(r.appt);
  };
  const complete = (appt: Appointment) => settle(appt, AppointmentStatus.COMPLETED);
  const confirm = (title: string, text: string, yes: string, run: () => void) => setOpen({ kind: 'confirm', title, text, yes, run });

  const menu = (appt: Appointment): MenuItem[] => {
    const { name } = describe(appt, business);
    const noun = !appt.eventType || appt.eventType === 'APPOINTMENT' ? 'visit' : describe(appt, business).what.toLowerCase();
    // A repeat is stored once, with the day it began. Edit that, or its earlier visits would be lost.
    const stored = appointments.find((a) => a.id === appt.id) ?? appt;
    return [
      ...(isOpen(appt) ? [{ text: 'Complete', icon: CheckCircle, run: () => complete(appt) }] : []),
      { text: 'Edit', icon: Pencil, run: () => setOpen({ kind: 'form', appt: stored, isNew: false }) },
      ...(isOpen(appt) ? [{
        text: `Cancel ${noun}`, icon: XCircle,
        run: () => confirm(`Cancel this ${noun}?`, `${name}, ${longDate(appt.date)} at ${formatTime(appt.time)}.${appt.recurrence ? ' Other repeats stay on the calendar.' : ''}`, `Cancel ${noun}`, () => settle(appt, AppointmentStatus.CANCELLED)),
      }] : []),
      ...(isOpen(appt) || appt.status === AppointmentStatus.BLOCKED ? [{ text: ELSEWHERE, icon: CalendarPlus, run: () => setOpen({ kind: 'export', appt }) }] : []),
      {
        text: 'Remove', icon: Trash2, danger: true,
        run: () => confirm(`Remove ${name}?`, appt.recurrence ? 'This removes every repeat from the calendar, past and future.' : `${longDate(appt.date)} at ${formatTime(appt.time)} will be taken off the calendar.`, 'Remove', () => onRemove(appt.id)),
      },
    ];
  };

  const windows = open && (
    open.kind === 'form' ? (
      <Dialog title={open.isNew ? 'New entry' : 'Edit'} onClose={close} keepOpen>
        <EntryForm entry={open.appt} isNew={open.isNew} services={business.services} onCancel={close} onSave={(appt) => { (open.isNew ? onAdd : onUpdate)(appt); close(); }} />
      </Dialog>
    ) : open.kind === 'confirm' ? (
      <Dialog title={open.title} onClose={close}>
        <p className="text-dim mb-7 break-words">{open.text}</p>
        <div className="flex flex-col-reverse sm:flex-row gap-3">
          <button type="button" onClick={close} className="btn btn-quiet flex-1">Keep it</button>
          <button type="button" onClick={() => { open.run(); close(); }} className="btn btn-danger flex-1">{open.yes}</button>
        </div>
      </Dialog>
    ) : open.kind === 'export' ? <Export appt={open.appt} business={business} saveFirst={saveFirst} onClose={close} /> : <Details key={open.appt.id} appt={open.appt} business={business} onClose={close} menu={menu(open.appt)} />
  );

  return { complete, menu, windows, show: (appt) => setOpen({ kind: 'details', appt }), add: (date, time) => setOpen({ kind: 'form', appt: newEntry(date, business.services, time), isNew: true }) };
}

const ELSEWHERE = 'Add to Google, Apple or Outlook';

const Export: React.FC<{ appt: Appointment; business: BusinessProfile; saveFirst?: () => Promise<boolean>; onClose: () => void }> = ({ appt, business, saveFirst, onClose }) => {
  const [saved, setSaved] = useState(false); // Until then, the file is made on this device
  const save = useRef(saveFirst);
  useEffect(() => { void save.current?.().then(setSaved); }, []);
  const event = ownerEvent(appt, business, business.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone);
  return (
    <Dialog title="Add to your calendar" onClose={onClose}>
      <p className="font-semibold break-words">{event.title}</p>
      <p className="text-dim tabular-nums mb-5">{longDate(appt.date)} at {formatTime(appt.time)}</p>
      <AddToCalendar event={event} file={saved ? visitFile(appt.id, appt.date) : undefined} />
      <p className="note mt-5">This adds it once. If you move or cancel it in Halo later, change it there too.</p>
    </Dialog>
  );
};

const STATUS_WORDS: Record<AppointmentStatus, string> = { CONFIRMED: 'Confirmed', PENDING: 'Not confirmed yet', COMPLETED: 'Completed', CANCELLED: 'Cancelled', BLOCKED: 'Blocked' };

const Details: React.FC<{ appt: Appointment; business: BusinessProfile; menu: MenuItem[]; onClose: () => void }> = ({ appt, business, menu, onClose }) => {
  const d = describe(appt, business);
  const rule = appt.recurrence;
  const unit = rule?.frequency === 'MONTHLY' ? 'month' : 'week';
  const facts: [string, React.ReactNode][] = [
    ['When', <>{longDate(appt.date)}<br />{formatTime(appt.time)}, {d.minutes} min</>],
    [d.price === null ? 'Type' : 'Service', d.what],
    ...(d.price === null ? [] : [['Price', `${formatMoney(d.price)}${appt.numberOfPeople ? ` for ${appt.numberOfPeople} ${appt.numberOfPeople === 1 ? 'person' : 'people'}` : ''}`] as [string, string]]),
    ['Status', STATUS_WORDS[appt.status]],
    ...(rule ? [['Repeats', `Every ${rule.interval > 1 ? `${rule.interval} ${unit}s` : unit}${rule.daysOfWeek?.length ? ` on ${rule.daysOfWeek.map((n) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][n]).join(', ')}` : ''}${rule.endDate ? ` until ${longDate(rule.endDate)}` : ''}`] as [string, string]] : []),
    ...(appt.notes ? [['Notes', appt.notes] as [string, string]] : []),
  ];
  return (
    <Dialog title={d.name} onClose={onClose}>
      <dl className="group-list mb-6">
        {facts.map(([name, value]) => <div key={name} className="flex justify-between gap-6 px-4 py-3"><dt className="text-dim">{name}</dt><dd className="text-right tabular-nums min-w-0 break-words whitespace-pre-line">{value}</dd></div>)}
      </dl>
      <div className="grid gap-3 grid-cols-2">
        {menu.map(({ text, run, danger }) => <button key={text} type="button" onClick={() => { onClose(); run(); }} className={`btn px-4 ${text === 'Complete' ? 'col-span-2' : text === ELSEWHERE ? 'btn-quiet col-span-2' : danger ? `btn-danger ${menu.length > 2 ? 'col-span-2' : ''}` : 'btn-quiet'}`}>{text}</button>)}
      </div>
    </Dialog>
  );
};
