/** Start and finish paid work, and see what today's came to. */
import React, { useEffect, useRef, useState } from 'react';
import { formatMoney, formatTime, shortDate, toLocalDateStr } from '../constants';
import { useNow } from '../services/useNow';
import { clockText, durationText, elapsedMs, isRunning, looksForgotten, minutesWorked, taskPay, timesOf, type NewTask } from '../shared/tasks';
import { whose, type MyTeam } from '../shared/team';
import type { Client, TaskType, TimeEntry } from '../types';
import { EditTask, StartTask } from './TaskForms';

const SHOWN = 3;

export interface TaskActions {
  start: (task: NewTask) => void;
  finish: (entry: TimeEntry) => void;
  save: (entry: TimeEntry) => void;
  remove: (id: string) => void;
}
interface TaskClockProps { entries: TimeEntry[]; types: TaskType[]; team?: MyTeam; clients: Client[]; today: string; actions: TaskActions }

const TaskClock: React.FC<TaskClockProps> = ({ entries, types, team, clients, today, actions }) => {
  const [open, setOpen] = useState<'start' | TimeEntry | null>(null);
  const [all, setAll] = useState(false);
  const startButton = useRef<HTMLButtonElement>(null);
  const [justFinished, setJustFinished] = useState<string | null>(null);
  // The button that was pressed is gone, so the keyboard moves to the next sensible one.
  useEffect(() => { if (justFinished) startButton.current?.focus({ preventScroll: true }); }, [justFinished]);

  const running = entries.filter(isRunning);
  const finished = entries.filter((e) => !isRunning(e) && e.date === today).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const total = finished.reduce((t, e) => ({ minutes: t.minutes + minutesWorked(e), cents: t.cents + Math.round(taskPay(e) * 100) }), { minutes: 0, cents: 0 });
  const finish = (e: TimeEntry) => { actions.finish(e); setJustFinished(e.id); };
  const last = entries.find((e) => e.id === justFinished && !isRunning(e));
  const outcome = last && `${last.task}: ${durationText(minutesWorked(last))}, ${formatMoney(taskPay(last))}.${last.date === today ? '' : ` Counted on ${shortDate(last.date)}.`}`;

  return (
    <section aria-label="Task clock" className="mb-8">
      {running.length ? (
        <div className="space-y-3">
          {/* Usually one. Two devices that were offline can each have started their own. */}
          {running.map((e) => <Running key={e.id} entry={e} whose={whose(e, team?.id)} today={today} onFinish={() => finish(e)} onSwitch={() => setOpen('start')} onEdit={() => setOpen(e)} />)}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-4 rounded-[22px] bg-raise py-4 pl-5 pr-4">
          <div className="min-w-0"><p className="font-semibold">Task clock</p><p className="note">{outcome ? <span aria-hidden="true">{outcome}</span> : entries.length ? 'No task running' : 'Get paid for the time a task takes'}</p></div>
          <button ref={startButton} type="button" onClick={() => setOpen('start')} className="btn btn-small shrink-0">Start task</button>
        </div>
      )}
      <p role="status" className="sr-only">{outcome}</p>

      {finished.length > 0 && (
        <div className="mt-4">
          <div className="flex items-baseline justify-between gap-4 px-1 mb-2 tabular-nums">
            <h2 className="font-semibold">Tasks done today</h2>
            <p className="note text-right">{durationText(total.minutes)}, {formatMoney(total.cents / 100)}</p>
          </div>
          <ul className="group-list">
            {(all ? finished : finished.slice(0, SHOWN)).map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => setOpen(e)} className="row-press w-full flex items-center justify-between gap-4 min-h-[60px] px-4 py-2.5 text-left">
                  <span className="min-w-0"><span className="block font-semibold break-words">{e.task}</span>{' '}
                    <span className="note block break-words">{[e.client, durationText(minutesWorked(e)), ['Personal', 'Not shared'].find((s) => s === whose(e, team?.id))].filter(Boolean).join(', ')}</span></span>{' '}
                  <span className="font-semibold tabular-nums shrink-0">{formatMoney(taskPay(e))}</span>
                </button>
              </li>
            ))}
          </ul>
          {finished.length > SHOWN && <button type="button" onClick={() => setAll(!all)} className="btn btn-quiet btn-small mt-3">{all ? 'Show fewer' : `Show all ${finished.length}`}</button>}
        </div>
      )}

      {open === 'start' && <StartTask types={types} team={team} clients={clients} running={running[0]} last={entries.at(-1)} onClose={() => setOpen(null)} onStart={(t) => { actions.start(t); setOpen(null); }} />}
      {open && open !== 'start' && (
        <EditTask
          entry={open} types={types} team={team} clients={clients} running={running.find((e) => e.id !== open.id)}
          onClose={() => setOpen(null)} onSave={(e) => { actions.save(e); setOpen(null); }} onRemove={(id) => { actions.remove(id); setOpen(null); }}
        />
      )}
    </section>
  );
};

const Running: React.FC<{ entry: TimeEntry; whose: string; today: string; onFinish: () => void; onSwitch: () => void; onEdit: () => void }> = ({ entry, whose: side, today, onFinish, onSwitch, onEdit }) => {
  const now = useNow(1000);
  const started = `${entry.date === today || entry.date === toLocalDateStr(now) ? '' : `${shortDate(entry.date)}, `}${formatTime(timesOf(entry).start)}`;
  return (
    <div className="rounded-[22px] bg-raise p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="heading break-words">{entry.task}</p>
          {entry.client && <p className="text-dim break-words">{entry.client}</p>}
        </div>
        <p role="timer" aria-label="Time worked" className="text-[1.75rem] leading-tight font-bold tracking-[-0.02em] tabular-nums shrink-0">{clockText(elapsedMs(entry, now))}</p>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mt-2 tabular-nums">
        <p className="note">{formatMoney(entry.rate)}/hour, {side}</p>
        <p className="font-semibold text-accent">{formatMoney(taskPay(entry, now))} so far</p>
      </div>
      {looksForgotten(entry, now) && <p className="mt-3 text-warn">Started {started}. Did you forget to finish it?</p>}
      <div className="flex flex-wrap gap-2 mt-4">
        <button type="button" aria-label={`Finish ${entry.task}`} onClick={onFinish} className="btn btn-small flex-1">Finish</button>
        <button type="button" onClick={onSwitch} className="btn btn-quiet btn-small">Switch task</button>
        <button type="button" aria-label={`Edit ${entry.task}`} onClick={onEdit} className="btn btn-quiet btn-small">Edit</button>
      </div>
    </div>
  );
};

export default TaskClock;
