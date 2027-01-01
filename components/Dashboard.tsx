import React, { useMemo, useState } from 'react';
import { formatMoney, formatTime, longDate, shortDate, toLocalDateStr } from '../constants';
import { minutesOf, useNow } from '../services/useNow';
import { dayPlan, inWords, upcomingVisits, type DayRow } from '../shared/day';
import { earnings } from '../shared/money';
import { addDays, appointmentsOn, resolvedVisits, toMinutes } from '../shared/scheduling';
import { AppointmentStatus, type Appointment, type BonusEntry, type BusinessProfile, type Client, type ClientRating, type TimeEntry } from '../types';
import Segments from './Segments';
import type { MyTeam } from '../shared/team';
import TaskClock, { type TaskActions } from './TaskClock';
import { clock, countVisits, describe, isOpen, TIMELINE, useVisitActions, VisitRow, type VisitActions } from './visits';

interface DashboardProps {
  business: BusinessProfile;
  appointments: Appointment[];
  bonusEntries: BonusEntry[];
  timeEntries: TimeEntry[];
  clients: Client[];
  tasks: TaskActions;
  team?: MyTeam;
  ratings: ClientRating[];
  onUpdateAppointment: (appt: Appointment) => void;
  onAddAppointment: (appt: Appointment) => void;
  onRemoveAppointment: (id: string) => void;
  saveFirst?: () => Promise<boolean>;
  /** The company whose calendar Halo hasn't been able to read for a day. */
  calendarProblem?: string;
  onFixCalendar: () => void;
  onNavigateToCalendar: () => void;
}

const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

/** The last 30 days. The business counts for 60% when team members were rated too. */
function averageRating(ratings: ClientRating[], now: Date) {
  const since = now.getTime() - 30 * 86_400_000;
  const recent = ratings.filter((r) => new Date(r.date).getTime() >= since);
  const business = average(recent.flatMap((r) => r.businessRating ?? []));
  const staff = average(recent.flatMap((r) => r.staffRating ?? []));
  return { count: recent.length, business, staff, total: business && staff ? business * 0.6 + staff * 0.4 : business || staff };
}

const Dashboard: React.FC<DashboardProps> = ({ business, appointments, bonusEntries, timeEntries, clients, tasks, team, ratings, onUpdateAppointment, onAddAppointment, onRemoveAppointment, saveFirst, calendarProblem, onFixCalendar, onNavigateToCalendar }) => {
  const now = useNow();
  const today = toLocalDateStr(now);
  const [tab, setTab] = useState<'Today' | 'Past'>('Today');
  const actions = useVisitActions({ business, appointments, onUpdate: onUpdateAppointment, onAdd: onAddAppointment, onRemove: onRemoveAppointment, saveFirst });

  const visits = useMemo(() => appointmentsOn(appointments, today), [appointments, today]);
  const rows = dayPlan(visits, business, minutesOf(now));
  const upcoming = useMemo(() => upcomingVisits(appointments, today, 3), [appointments, today]);
  const money = useMemo(() => earnings({ business, appointments, bonusEntries, timeEntries, expenses: [], today }), [business, appointments, bonusEntries, timeEntries, today]);
  const rating = averageRating(ratings, now);
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6);
    return { date, count: appointmentsOn(appointments, date).filter((a) => isOpen(a) || a.status === AppointmentStatus.COMPLETED).length };
  }), [appointments, today]);
  const busiest = Math.max(...week.map((d) => d.count), 1);

  return (
    <div className="mx-auto max-w-[1120px] px-5 pt-2 pb-28 lg:px-10 lg:pt-8">
      <header className="flex items-end justify-between gap-4 mb-5 lg:block lg:mb-7 lg:pr-56">
        <div>
          <h1 className="title whitespace-nowrap lg:text-[2.75rem]"><span className="lg:hidden">{shortDate(today)}</span><span className="hidden lg:inline">{longDate(today)}</span></h1>
          <p className="text-dim tabular-nums mt-1.5 lg:text-lg">{countVisits(visits)}</p>
        </div>
        <div className="lg:hidden"><Segments label="Which appointments" options={['Today', 'Past']} value={tab} onChange={setTab} /></div>
      </header>

      {calendarProblem && (
        <div role="status" className="group-list flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3.5 mb-6">
          <p className="flex-1 min-w-[14rem]"><span className="font-semibold block">Halo can't read your {calendarProblem} calendar</span><span className="note">New plans there aren't blocking bookings.</span></p>
          <button type="button" onClick={onFixCalendar} className="btn btn-quiet btn-small">See why</button>
        </div>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-14">
        <div>
        <TaskClock team={team} entries={timeEntries} types={business.taskTypes ?? []} clients={clients} today={today} actions={tasks} />
        <section aria-label={tab === 'Today' ? "Today's appointments" : 'Past appointments'}>
          <div className="hidden lg:flex justify-between items-center mb-4">
            <Segments label="Which appointments" options={['Today', 'Past']} value={tab} onChange={setTab} />
            <button type="button" onClick={onNavigateToCalendar} className="btn btn-quiet btn-small">Full calendar</button>
          </div>
          {tab === 'Past' ? <Past appointments={appointments} today={today} business={business} actions={actions} /> : rows.length ? (
            <ol>{rows.map((row) => <Row key={row.kind === 'visit' ? row.appt.id : row.kind} row={row} now={now} business={business} actions={actions} onFill={onNavigateToCalendar} />)}</ol>
          ) : (
            <div className="py-10">
              <p className="heading">Nothing booked today</p>
              <p className="text-dim mt-1 mb-5">Your whole day is open.</p>
              <button type="button" onClick={onNavigateToCalendar} className="btn btn-quiet btn-small">Fill a slot</button>
            </div>
          )}
        </section>
        </div>

        <div className="mt-10 space-y-10 lg:mt-0">
          <dl className="group-list tabular-nums">
            {[['Earned today', formatMoney(money.today)], ['Earned, all time', formatMoney(money.gross)]].map(([name, value]) => (
              <div key={name} className="flex justify-between gap-4 px-4 py-3.5"><dt className="text-dim">{name}</dt><dd className="font-semibold">{value}</dd></div>
            ))}
            <div className="flex justify-between gap-4 px-4 py-3.5">
              <dt className="text-dim">Client rating</dt>
              <dd className="text-right font-semibold">
                {rating.count ? `${rating.total.toFixed(1)} of 5` : 'No ratings yet'}
                {rating.count > 0 && <span className="note block font-normal">{rating.count} in the last 30 days</span>}
                {rating.business > 0 && rating.staff > 0 && <span className="note block font-normal">Business {rating.business.toFixed(1)}, team {rating.staff.toFixed(1)}</span>}
              </dd>
            </div>
          </dl>

          <section aria-labelledby="coming-up">
            <h2 id="coming-up" className="heading mb-3">Coming up</h2>
            {upcoming.length ? (
              <ul className="group-list">
                {upcoming.map((appt) => {
                  const d = describe(appt, business);
                  const soon = appt.date <= addDays(today, 6);
                  return (
                    <li key={`${appt.id}-${appt.date}`} className="flex justify-between gap-4 px-4 py-3">
                      <div className="min-w-0"><p className="font-semibold break-words">{d.name}</p><p className="note">{d.what}</p></div>
                      <p className="text-[0.9375rem] tabular-nums text-right shrink-0">{soon ? shortDate(appt.date).slice(0, 3) : shortDate(appt.date)} {!soon && <br />}{formatTime(appt.time)}</p>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-dim">Nothing booked after today.</p>}
            <button type="button" onClick={onNavigateToCalendar} className="btn btn-quiet btn-small mt-4">View all</button>
          </section>

          <section aria-labelledby="last-week">
            <h2 id="last-week" className="heading mb-4">Bookings, last 7 days</h2>
            <ol className="flex items-end gap-2.5 h-36 tabular-nums text-[0.8125rem] text-dim">
              {week.map(({ date, count }) => (
                <li key={date} className="flex-1 flex flex-col items-center justify-end gap-1.5">
                  <span className={count ? 'text-ink font-medium' : 'sr-only'}>{count}</span>
                  <span className={`w-full ${count ? 'bg-brand rounded-t-lg rounded-b-sm' : 'bg-rail rounded-full'}`} style={{ height: count ? Math.round((count / busiest) * 88) : 3 }} />
                  {shortDate(date).slice(0, 3)}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
      {actions.windows}
    </div>
  );
};

const Row: React.FC<{ row: DayRow; now: Date; business: BusinessProfile; actions: VisitActions; onFill: () => void }> = ({ row, now, business, actions, onFill }) => {
  if (row.kind !== 'visit') {
    const isNow = row.kind === 'now';
    const text = row.kind === 'gap' ? `Free ${clock(row.from)} to ${clock(row.to)}` : row.freeUntil ? `Free until ${clock(row.freeUntil)}` : row.suggest ? 'Free for the rest of the day' : 'Nothing else today';
    const suggest = row.kind === 'gap' || row.suggest;
    return (
      <li className={`${TIMELINE} items-center min-h-[60px]`}>
        <span className="text-right tabular-nums text-[0.9375rem] font-bold text-accent">{isNow && <><span className="sr-only">Now, </span>{clock(`${now.getHours()}:${now.getMinutes()}`)}</>}</span>
        <span className="relative self-stretch flex items-center justify-center before:content-[''] before:absolute before:inset-y-0 before:left-[10px] before:w-px before:bg-rail">{isNow && <span className="relative w-4 h-[3px] rounded-full bg-accent" />}</span>
        <span className="text-[0.9375rem] tabular-nums">{text}</span>
        {suggest && <button type="button" onClick={onFill} className="btn btn-quiet btn-small mr-9">Fill slot</button>}
      </li>
    );
  }
  const { appt, state, end, startsIn } = row;
  const d = describe(appt, business);
  return (
    <VisitRow
      appt={appt} business={business} state={state} actions={actions}
      focus={!row.focus ? undefined : state === 'now' ? `Now, until ${clock(end)}` : `In ${inWords(startsIn)}`}
      note={state === 'overdue' ? <>{d.what}<span className="block sm:inline"><span className="hidden sm:inline">, finished </span><span className="sm:hidden">Ended </span>{clock(end)}</span></> : state === 'done' ? `${d.what}, done` : undefined}
      complete={state === 'overdue' ? 'main' : row.focus ? (state === 'now' && toMinutes(end) - minutesOf(now) <= 5 ? 'main' : 'quiet') : undefined}
    />
  );
};

/** Everything completed, and everything before today, newest first. */
const Past: React.FC<{ appointments: Appointment[]; today: string; business: BusinessProfile; actions: VisitActions }> = ({ appointments, today, business, actions }) => {
  const days = useMemo(() => {
    const isResolved = resolvedVisits(appointments);
    const past = appointments
      .filter((a) => a.status !== AppointmentStatus.BLOCKED && (a.status === AppointmentStatus.COMPLETED || a.date < today) && !isResolved(a, a.date))
      .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time));
    return [...new Set(past.map((a) => a.date))].map((date) => ({ date, list: past.filter((a) => a.date === date) }));
  }, [appointments, today]);
  if (!days.length) return <p className="text-dim py-8">Finished appointments will appear here.</p>;
  return (
    <>
      {days.map(({ date, list }) => (
        <section key={date} className="mb-6">
          <h2 className="heading mb-1 mt-2">{date === today ? 'Today' : longDate(date)}{date.slice(0, 4) !== today.slice(0, 4) && `, ${date.slice(0, 4)}`}</h2>
          <ol>
            {list.map((appt) => {
              const d = describe(appt, business);
              const state = appt.status === AppointmentStatus.COMPLETED ? 'done' : appt.status === AppointmentStatus.CANCELLED ? 'cancelled' : 'overdue';
              return <VisitRow key={appt.id} appt={appt} business={business} actions={actions} state={state} complete={state === 'overdue' ? 'main' : undefined} note={state === 'done' && d.price !== null ? `${d.what}, ${formatMoney(d.price)}` : undefined} />;
            })}
          </ol>
        </section>
      ))}
    </>
  );
};

export default Dashboard;
