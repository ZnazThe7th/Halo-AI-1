import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatTime, longDate, toLocalDateStr } from '../constants';
import { minutesOf, useNow } from '../services/useNow';
import { dayPlan, type VisitState } from '../shared/day';
import { addDays, appointmentsOn, durationOf, toMinutes, toTime } from '../shared/scheduling';
import { AppointmentStatus, type Appointment, type BusinessProfile } from '../types';
import Segments from './Segments';
import { clock, countVisits, describe, isOpen, useVisitActions, VisitRow } from './visits';

interface CalendarViewProps {
  appointments: Appointment[];
  business: BusinessProfile;
  onUpdateAppointment: (appt: Appointment) => void;
  onAddAppointment: (appt: Appointment) => void;
  onRemoveAppointment: (id: string) => void;
  saveFirst?: () => Promise<boolean>;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOUR_PX = 64;
const FILTERS = [
  { value: 'ALL', name: 'All types' }, { value: AppointmentStatus.CONFIRMED, name: 'Confirmed' }, { value: AppointmentStatus.PENDING, name: 'Not confirmed' },
  { value: AppointmentStatus.COMPLETED, name: 'Completed' }, { value: AppointmentStatus.BLOCKED, name: 'Blocked' },
];
const weekdayOf = (date: string) => new Date(`${date}T12:00:00`).getDay();

/** The same day one month on, or that month's last day if it is shorter. */
function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(y, m + months, 0).getDate();
  return toLocalDateStr(new Date(y, m - 1 + months, Math.min(d, last)));
}

const CalendarView: React.FC<CalendarViewProps> = ({ appointments, business, onUpdateAppointment, onAddAppointment, onRemoveAppointment, saveFirst }) => {
  const now = useNow();
  const today = toLocalDateStr(now);
  const [chosen, setChosen] = useState(today);
  const [view, setView] = useState<'Month' | 'Week'>('Month');
  const [filter, setFilter] = useState('ALL');
  const actions = useVisitActions({ business, appointments, onUpdate: onUpdateAppointment, onAdd: onAddAppointment, onRemove: onRemoveAppointment, saveFirst });

  const weekStart = addDays(chosen, -weekdayOf(chosen));
  const first = `${chosen.slice(0, 7)}-01`;
  const dates = view === 'Week'
    ? Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
    : Array.from({ length: new Date(Number(chosen.slice(0, 4)), Number(chosen.slice(5, 7)), 0).getDate() }, (_, i) => addDays(first, i));
  const range = `${dates[0]} ${dates.length}`;
  const byDate = useMemo(
    () => new Map(dates.map((d) => [d, appointmentsOn(appointments, d).filter((a) => filter === 'ALL' || a.status === filter)])),
    // `range` stands for `dates`, which is a new list on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appointments, filter, range],
  );
  const day = byDate.get(chosen)!;
  const states = new Map<string, VisitState>();
  if (chosen === today) for (const row of dayPlan(day, business, minutesOf(now))) if (row.kind === 'visit') states.set(row.appt.id, row.state);
  const stateOf = (a: Appointment): VisitState => states.get(a.id)
    ?? ({ COMPLETED: 'done', CANCELLED: 'cancelled', BLOCKED: 'blocked', CONFIRMED: 'later', PENDING: 'later' } as const)[a.status];

  const move = (by: number) => setChosen(view === 'Month' ? addMonths(chosen, by) : addDays(chosen, by * 7));
  const unit = view.toLowerCase();

  return (
    <div className="px-5 pt-2 pb-28 lg:px-10 lg:pt-8 lg:pb-16 xl:pb-0 xl:pr-0 xl:flex xl:min-h-dvh">
      <div className="min-w-0 xl:flex-1 xl:pr-7 xl:pb-16">
        <header className="mb-4">
          <div className="flex items-center justify-between lg:justify-start gap-2 mb-4 -mr-2.5 lg:pr-56 xl:pr-0">
            <h1 className="title whitespace-nowrap text-[1.875rem] lg:text-[2.375rem]" aria-live="polite">{new Date(`${chosen}T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h1>
            <div className="flex shrink-0">
              <button type="button" aria-label={`Previous ${unit}`} className="btn-icon !text-ink" onClick={() => move(-1)}><ChevronLeft className="w-6 h-6" /></button>
              <button type="button" aria-label={`Next ${unit}`} className="btn-icon !text-ink" onClick={() => move(1)}><ChevronRight className="w-6 h-6" /></button>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Segments label="Calendar view" options={['Month', 'Week']} value={view} onChange={setView} />
            <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value)} className="input !w-auto !rounded-full !bg-raise !border-transparent min-h-[50px] pl-5">
              {FILTERS.map((f) => <option key={f.value} value={f.value}>{f.name}</option>)}
            </select>
          </div>
        </header>

        {view === 'Month'
          ? <Month dates={dates} byDate={byDate} business={business} today={today} chosen={chosen} onChoose={setChosen} />
          : <Week dates={dates} byDate={byDate} business={business} today={today} chosen={chosen} now={minutesOf(now)} onChoose={setChosen} onOpen={actions.show} onAdd={actions.add} />}
      </div>

      <section aria-labelledby="chosen-day" className="mt-4 pt-5 border-t border-line xl:mt-0 xl:-mt-8 xl:pt-[104px] xl:w-[336px] xl:shrink-0 xl:border-t-0 xl:border-l xl:pl-5 xl:pr-6 xl:pb-28">
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="min-w-0">
            <h2 id="chosen-day" className="heading">{longDate(chosen)}</h2>
            <p className="note tabular-nums">{countVisits(day)}</p>
          </div>
          <button type="button" onClick={() => actions.add(chosen)} className="btn btn-small">Add</button>
        </div>
        <ol>{day.map((appt) => <VisitRow key={appt.id} appt={appt} business={business} state={stateOf(appt)} actions={actions} narrow />)}</ol>
      </section>
      {actions.windows}
    </div>
  );
};

interface GridProps {
  dates: string[];
  byDate: Map<string, Appointment[]>;
  business: BusinessProfile;
  today: string;
  chosen: string;
  onChoose: (date: string) => void;
}

/** One or two words for a small cell: a first name, or what it is. */
const inShort = (appt: Appointment, business: BusinessProfile) => {
  const d = describe(appt, business);
  if (appt.clientNames && appt.clientNames.length > 1) return 'Group';
  return d.price === null ? d.what : d.name.split(' ')[0];
};

const Month: React.FC<GridProps> = ({ dates, byDate, business, today, chosen, onChoose }) => (
  <div className="tabular-nums -mx-2 md:mx-0">
    <div className="grid grid-cols-7 text-[0.8125rem] text-dim" aria-hidden="true">
      {WEEKDAYS.map((d) => <span key={d} className="py-2 text-center md:text-left md:pl-3.5"><span className="md:hidden">{d[0]}</span><span className="hidden md:inline">{d}</span></span>)}
    </div>
    <div className="grid grid-cols-7 md:border-t md:border-line">
      {Array.from({ length: weekdayOf(dates[0]) }, (_, i) => <span key={i} className="md:border-b md:border-line" />)}
      {dates.map((date) => {
        const list = byDate.get(date)!.filter((a) => a.status !== AppointmentStatus.CANCELLED);
        const isToday = date === today;
        const isChosen = date === chosen;
        return (
          <button
            key={date} type="button" onClick={() => onChoose(date)} aria-pressed={isChosen} aria-current={isToday ? 'date' : undefined}
            aria-label={`${longDate(date)}${list.length ? `, ${countVisits(list).toLowerCase()}` : ''}`}
            className={`row-press min-w-0 flex flex-col items-center min-h-[54px] pt-1 gap-1 rounded-xl md:items-stretch md:min-h-[112px] md:p-1.5 md:rounded-none md:border-b md:border-line md:text-left ${isChosen ? 'md:bg-raise' : ''}`}
          >
            <span className={`w-9 h-9 flex items-center justify-center rounded-full text-[1.0625rem] font-medium md:w-8 md:h-8 md:text-base ${isToday ? 'bg-brand text-black font-bold' : isChosen ? 'bg-quiet font-semibold' : ''} ${isToday && isChosen ? 'ring-2 ring-accent ring-offset-2 ring-offset-page md:ring-0 md:ring-offset-0' : ''}`}>{Number(date.slice(8))}</span>
            <span className="flex gap-[3px] h-[5px] md:hidden">{list.slice(0, 3).map((a) => <span key={a.id} className={`w-[5px] h-[5px] rounded-full ${isOpen(a) && date >= today ? 'bg-accent' : 'bg-off'}`} />)}</span>
            <span className="hidden md:block text-[0.8125rem] leading-[1.55] pl-0.5">
              {list.slice(0, list.length > 3 ? 2 : 3).map((a) => <span key={a.id} className={`block truncate ${isOpen(a) && date >= today ? '' : 'text-dim'}`}>{clock(a.time)} {inShort(a, business)}</span>)}
              {list.length > 3 && <span className="block text-dim">{list.length - 2} more</span>}
            </span>
          </button>
        );
      })}
    </div>
  </div>
);

const Week: React.FC<GridProps & { now: number; onOpen: (appt: Appointment) => void; onAdd: (date: string, time: string) => void }> = ({ dates, byDate, business, today, chosen, now, onChoose, onOpen, onAdd }) => {
  const box = useRef<HTMLDivElement>(null);
  const opens = Math.min(toMinutes(business.workingHours.start), ...dates.flatMap((d) => byDate.get(d)!.map((a) => toMinutes(a.time))));
  useLayoutEffect(() => {
    const el = box.current!;
    el.scrollTop = Math.max(0, (opens / 60) * HOUR_PX - 12);
    const column = el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (column) el.scrollLeft = column.offsetLeft - 48;
    // Only when another week is shown. Saving a visit must not move the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dates[0]]);

  return (
    <div ref={box} className="relative h-[62dvh] min-h-[380px] xl:h-[calc(100dvh-200px)] overflow-auto overscroll-contain rounded-[20px] bg-raise tabular-nums">
      <div className="min-w-[680px] md:min-w-0">
        <div className="sticky top-0 z-20 grid grid-cols-[48px_repeat(7,minmax(0,1fr))] bg-raise border-b border-line">
          <span className="sticky left-0 z-10 bg-raise" />
          {dates.map((d) => (
            <button key={d} type="button" aria-label={longDate(d)} aria-pressed={d === chosen} aria-current={d === today ? 'date' : undefined} onClick={() => onChoose(d)} className="row-press flex items-center justify-center gap-1.5 min-h-[50px] text-sm text-dim">
              {WEEKDAYS[weekdayOf(d)]}<span className={`w-8 h-8 flex items-center justify-center rounded-full font-semibold ${d === today ? 'bg-brand text-black' : d === chosen ? 'bg-quiet text-ink' : 'text-ink'}`}>{Number(d.slice(8))}</span>
            </button>
          ))}
        </div>
        <div className="relative grid grid-cols-[48px_repeat(7,minmax(0,1fr))]" style={{ height: 24 * HOUR_PX }}>
          <div className="sticky left-0 z-10 bg-raise text-xs text-dim">
            {Array.from({ length: 23 }, (_, i) => <span key={i} className="absolute right-2 -translate-y-1/2" style={{ top: (i + 1) * HOUR_PX }}>{formatTime(`${i + 1}:00`).replace(':00', '')}</span>)}
          </div>
          {dates.map((d) => (
            <div
              key={d} className="relative border-l border-line"
              style={{ backgroundImage: 'linear-gradient(var(--line) 1px, transparent 1px)', backgroundSize: `100% ${HOUR_PX}px` }}
              // A shortcut for a mouse or finger. The Add button does the same from the keyboard.
              onClick={(e) => { const at = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / (HOUR_PX / 2)) * 30; onChoose(d); onAdd(d, toTime(Math.min(at, 23 * 60 + 30))); }}
            >
              {d === today && <span className="absolute inset-x-0 z-[6] h-0.5 bg-accent pointer-events-none" style={{ top: (now / 60) * HOUR_PX }} />}
              {byDate.get(d)!.map((appt) => {
                const info = describe(appt, business);
                const live = isOpen(appt);
                return (
                  <button
                    key={appt.id} type="button" onClick={(e) => { e.stopPropagation(); onChoose(d); onOpen(appt); }}
                    aria-label={`${info.name}, ${info.what}, ${formatTime(appt.time)}`}
                    className={`absolute inset-x-0.5 z-[5] overflow-hidden rounded-lg border-l-[3px] bg-quiet px-1.5 py-1 text-left text-xs leading-tight ${live ? 'border-brand' : 'border-rail text-dim'} ${appt.status === AppointmentStatus.CANCELLED ? 'line-through' : ''}`}
                    style={{ top: (toMinutes(appt.time) / 60) * HOUR_PX + 1, height: Math.max(44, (durationOf(appt, business.services) / 60) * HOUR_PX - 2) }}
                  >
                    <span className="block font-semibold truncate">{info.name}</span>
                    <span className={`block truncate ${appt.status === AppointmentStatus.PENDING ? 'text-warn' : 'text-dim'}`}>{clock(appt.time)}{appt.status === AppointmentStatus.PENDING && ' unconfirmed'}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default CalendarView;
