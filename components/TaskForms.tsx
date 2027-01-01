/** Starting a task, fixing one, and setting up what people are paid for. */
import React, { useId, useState } from 'react';
import { formatMoney } from '../constants';
import { durationText, isRunning, minutesWorked, taskPay, timesOf, withTimes, type NewTask, type Times } from '../shared/tasks';
import { atTeamRate, currentRates, markFor, whose, type MyTeam, type Whose } from '../shared/team';
import type { Client, TaskType, TimeEntry } from '../types';
import Dialog from './Dialog';
import Segments from './Segments';

/** In a team the choice is whether the team gets it. On your own it's the business or you. */
const sidesIn = (team?: MyTeam): readonly Whose[] => [team ? 'Team' : 'Business', 'Personal'];
const rateOf = (text: string): number | null => { const n = Number(text); return text.trim() && Number.isFinite(n) && n >= 0 ? n : null; };
const NO_RATE = 'Enter an hourly rate.';

/** Checks a typed task name and rate. */
function readType(name: string, rate: string, types: TaskType[], id: string = crypto.randomUUID()): { type: TaskType } | { error: string } {
  const typed = name.trim();
  if (!typed) return { error: 'Enter a name for the task.' };
  const known = types.find((t) => t.id !== id && t.name.toLowerCase() === typed.toLowerCase());
  if (known) return { error: `You already have a task called ${known.name}.` };
  const dollars = rateOf(rate);
  return dollars === null ? { error: NO_RATE } : { type: { id, name: typed, rate: dollars } };
}

const Field: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }> = ({ label, hint, className = '', ...input }) => {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="label">{label}{hint && <span className="text-dim font-normal"> {hint}</span>}</label>
      <input id={id} autoComplete="off" className={`input ${className}`} {...input} />
    </div>
  );
};
const RateField: React.FC<{ value: string; onChange: (value: string) => void }> = ({ value, onChange }) =>
  <Field label="Hourly rate" hint="in dollars" type="number" inputMode="decimal" min="0" step="any" value={value} onChange={(e) => onChange(e.target.value)} />;
const ClientField: React.FC<{ value: string; clients: Client[]; onChange: (value: string) => void }> = ({ value, clients, onChange }) => {
  const list = useId();
  return (
    <>
      <Field label="Client or case" hint="(optional)" type="text" maxLength={120} list={list} value={value} onChange={(e) => onChange(e.target.value)} />
      <datalist id={list}>{clients.map((c) => <option key={c.id} value={c.name} />)}</datalist>
    </>
  );
};
/** In a shared team this decides who can see the task, so it says so. */
const SideField: React.FC<{ side: Whose; team?: MyTeam; options?: readonly Whose[]; onChange: (side: Whose) => void }> = ({ side, team, options = sidesIn(team), onChange }) => (
  <div>
    <p className="label">For</p>
    <Segments wide label="Who the task is for" options={options} value={side} onChange={onChange} />
    {team && <p className="note mt-2 break-words">{side === 'Team' ? (team.role === 'owner' ? `Counts for ${team.name}.` : `${team.owner} sees this task and its pay.`) : 'Only you see this.'}</p>}
  </div>
);
const Problem: React.FC<{ text: string }> = ({ text }) => (text ? <p role="alert" className="text-danger">{text}</p> : null);

interface StartTaskProps {
  /** The shared team, whose tasks and rates are used for its work. */
  team?: MyTeam;
  types: TaskType[];
  clients: Client[];
  /** What is running now, which this will finish. */
  running?: TimeEntry;
  /** The last choices made, as people often do the same kind of work again. */
  last?: TimeEntry;
  onStart: (task: NewTask) => void;
  onClose: () => void;
}

export const StartTask: React.FC<StartTaskProps> = ({ types: own, team, clients, running, last, onStart, onClose }) => {
  const [personal, setPersonal] = useState(!!last?.personal);
  const side: Whose = personal ? 'Personal' : sidesIn(team)[0];
  const listFor = (s: Whose) => (team && s === 'Team' ? currentRates(team.rates).tasks : own);
  const firstOf = (list: TaskType[]) => {
    const others = list.filter((t) => t.id !== running?.taskTypeId);
    return (others.find((t) => t.id === last?.taskTypeId) ?? others[0] ?? list[0])?.id ?? '';
  };
  const types = listFor(side);
  const forTeam = !!team && !personal;
  const [chosen, setChosen] = useState<string>(firstOf(types));
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [client, setClient] = useState('');
  const [error, setError] = useState('');

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    const known = types.find((t) => t.id === chosen);
    if (forTeam && !known) return setError(`${team.name} has no tasks yet.`);
    const r = known ? { type: known } : readType(name, rate, types);
    if ('error' in r) setError(r.error); else onStart({ type: r.type, client, personal, team: forTeam ? team.id : undefined });
  };
  const chooseSide = (s: Whose) => { setError(''); setPersonal(s === 'Personal'); if (team) setChosen(firstOf(listFor(s))); };
  const sideField = <SideField side={side} team={team} onChange={chooseSide} />;

  return (
    <Dialog title={running ? 'Switch task' : 'Start a task'} onClose={onClose} keepOpen>
      <form onSubmit={start} noValidate className="space-y-5">
        {running && <p className="text-dim -mt-2">Starting this finishes {running.task}.</p>}
        {team && sideField}
        {forTeam && !types.length && <p className="text-dim">{team.role === 'owner' ? `Add ${team.name}'s tasks and rates on the Team page first.` : `${team.owner} hasn't added any tasks yet.`}</p>}
        {types.length > 0 && (
          <fieldset className="min-w-0">
            <legend className="label">Task</legend>
            <div className="flex flex-wrap gap-2">
              {[...types, ...(forTeam ? [] : [{ id: '', name: 'New task', rate: null }])].map((t) => (
                <label key={t.id} className="choice min-h-[44px] max-w-full px-4 py-1.5 gap-2 text-[0.9375rem] cursor-pointer">
                  <input type="radio" name="task" className="sr-only" checked={chosen === t.id} onChange={() => { setError(''); setChosen(t.id); }} />
                  <span className="min-w-0 break-words">{t.name}</span>{t.rate !== null && <span className="font-normal tabular-nums">{formatMoney(t.rate)}/h</span>}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {!chosen && !forTeam && (
          <>
            <Field label="Task name" type="text" maxLength={80} placeholder="Email" value={name} onChange={(e) => { setError(''); setName(e.target.value); }} />
            <RateField value={rate} onChange={(v) => { setError(''); setRate(v); }} />
          </>
        )}
        <ClientField value={client} clients={clients} onChange={setClient} />
        {!team && sideField}
        <Problem text={error} />
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className="btn btn-quiet flex-1">Cancel</button>
          <button type="submit" className="btn flex-1">Start</button>
        </div>
      </form>
    </Dialog>
  );
};

interface EditTaskProps {
  entry: TimeEntry;
  team?: MyTeam;
  types: TaskType[];
  clients: Client[];
  /** Another task that is running, so this one can't be set running too. */
  running?: TimeEntry;
  onSave: (entry: TimeEntry) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}

export const EditTask: React.FC<EditTaskProps> = ({ entry, types: own, team, clients, running, onSave, onRemove, onClose }) => {
  const [draft, setDraft] = useState(entry);
  const [times, setTimes] = useState<Times>(timesOf(entry));
  const [rate, setRate] = useState(String(entry.rate));
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [side, setSide] = useState<Whose>(whose(entry, team?.id));
  const forTeam = !!team && side === 'Team';
  const types = forTeam ? currentRates(team.rates).tasks : own;
  const listed = types.some((t) => t.id === draft.taskTypeId);
  const change = (next: Partial<TimeEntry>) => { setError(''); setDraft((d) => ({ ...d, ...next })); };
  const changeTime = (next: Partial<Times>) => { setError(''); setTimes((t) => ({ ...t, ...next })); };
  const choose = (id: string) => {
    const t = types.find((x) => x.id === id);
    if (!t) return;
    change({ taskTypeId: t.id, task: t.name });
    setRate(String(t.rate));
  };

  const chooseSide = (next: Whose) => {
    setError('');
    setSide(next);
    if (!team || next !== 'Team' || atTeamRate(draft, team.rates)) return;
    // It was one of their own tasks, so pick the team's task with the same name
    const list = currentRates(team.rates).tasks;
    const t = list.find((x) => x.name.toLowerCase() === draft.task.toLowerCase()) ?? list[0];
    if (t) change({ taskTypeId: t.id, task: t.name });
  };

  const read = (): { entry: TimeEntry } | { error: string } => {
    const mark = team ? markFor(side, team.id) : { personal: side === 'Personal' || undefined, team: side === 'Personal' ? undefined : entry.team };
    if (!times.finish && running) return { error: `Finish ${running.task} first. One task runs at a time.` };
    if (forTeam) {
      const r = withTimes({ ...draft, ...mark, client: draft.client?.trim() || undefined }, times, new Date());
      if ('error' in r) return r;
      const priced = atTeamRate(r.entry, team.rates);
      return priced ? { entry: priced } : { error: `Choose one of ${team.name}'s tasks.` };
    }
    const dollars = rateOf(rate);
    if (dollars === null) return { error: NO_RATE };
    return withTimes({ ...draft, ...mark, rate: dollars, client: draft.client?.trim() || undefined }, times, new Date());
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const r = read();
    if ('error' in r) setError(r.error); else onSave(r.entry);
  };
  const preview = read();

  return (
    <Dialog title="Edit task" onClose={onClose} keepOpen>
      <form onSubmit={save} noValidate className="space-y-5">
        <div>
          <label htmlFor="task-type" className="label">Task</label>
          <select id="task-type" className="input" value={draft.taskTypeId} onChange={(e) => choose(e.target.value)}>
            {!listed && <option value={draft.taskTypeId}>{draft.task}</option>}
            {types.map((t) => <option key={t.id} value={t.id}>{t.id === draft.taskTypeId ? draft.task : t.name}</option>)}
          </select>
        </div>
        <ClientField value={draft.client ?? ''} clients={clients} onChange={(client) => change({ client })} />
        <Field label="Date" type="date" value={times.date} onChange={(e) => changeTime({ date: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start" type="time" className="px-3" value={times.start} onChange={(e) => changeTime({ start: e.target.value })} />
          <Field label="Finish" type="time" className="px-3" value={times.finish} onChange={(e) => changeTime({ finish: e.target.value })} />
        </div>
        {isRunning(entry) && <p className="note -mt-2">Leave Finish empty while you're still working.</p>}
        {forTeam
          ? 'entry' in preview && <p className="text-dim break-words">{formatMoney(preview.entry.rate)} an hour, set by {team.name}</p>
          : <RateField value={rate} onChange={(v) => { setError(''); setRate(v); }} />}
        <SideField side={side} team={team} options={team && whose(entry, team.id) === 'Not shared' ? ['Team', 'Not shared', 'Personal'] : undefined} onChange={chooseSide} />
        {'entry' in preview && !isRunning(preview.entry) && <p className="heading tabular-nums">{durationText(minutesWorked(preview.entry))}, {formatMoney(taskPay(preview.entry))}</p>}
        <Problem text={error} />
        {deleting ? (
          <div role="group" aria-label="Delete this task?">
            <p className="font-medium mb-3">Delete this task and its pay?</p>
            <div className="flex gap-3">
              <button type="button" onClick={() => setDeleting(false)} className="btn btn-quiet flex-1">Keep it</button>
              <button type="button" autoFocus onClick={() => onRemove(entry.id)} className="btn btn-danger flex-1">Yes, delete</button>
            </div>
          </div>
        ) : (
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={() => setDeleting(true)} className="btn btn-danger flex-1">Delete</button>
            <button type="submit" className="btn flex-1">Save</button>
          </div>
        )}
      </form>
    </Dialog>
  );
};

interface TaskTypeFormProps { type?: TaskType; types: TaskType[]; /** Why the last save failed */ problem?: string; onSave: (type: TaskType) => void; onRemove: (id: string) => void; onClose: () => void }

export const TaskTypeForm: React.FC<TaskTypeFormProps> = ({ type, types, problem, onSave, onRemove, onClose }) => {
  const [name, setName] = useState(type?.name ?? '');
  const [rate, setRate] = useState(type ? String(type.rate) : '');
  const [error, setError] = useState('');
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const r = readType(name, rate, types, type?.id);
    if ('error' in r) setError(r.error); else onSave(r.type);
  };
  return (
    <Dialog title={type ? 'Edit task' : 'Add a task'} onClose={onClose} keepOpen>
      <form onSubmit={save} noValidate className="space-y-5">
        <Field label="Task name" type="text" maxLength={80} placeholder="Email" value={name} onChange={(e) => { setError(''); setName(e.target.value); }} />
        <RateField value={rate} onChange={(v) => { setError(''); setRate(v); }} />
        {type && <p className="note">Work you've already clocked keeps its old name and rate.</p>}
        <Problem text={error || problem || ''} />
        <div className="flex gap-3 pt-2">
          {type ? <button type="button" onClick={() => onRemove(type.id)} className="btn btn-danger flex-1">Remove</button> : <button type="button" onClick={onClose} className="btn btn-quiet flex-1">Cancel</button>}
          <button type="submit" className="btn flex-1">Save</button>
        </div>
      </form>
    </Dialog>
  );
};
