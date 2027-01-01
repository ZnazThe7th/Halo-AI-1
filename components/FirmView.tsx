/** The firm's month. Everyone sees what it came to. Only the owner sees who did what. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { formatMoney, formatTime, shortDate, toLocalDateStr } from '../constants';
import type { FirmInvite, FirmPage, FirmSource } from '../services/apiService';
import { currentRates, type MyFirm, type PersonMonth } from '../shared/firm';
import { durationText } from '../shared/tasks';
import type { TaskType } from '../types';
import Dialog from './Dialog';
import { NameFirm } from './FirmSettings';
import { TaskTypeForm } from './TaskForms';

const monthName = (month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const move = (month: string, by: number) => { const d = new Date(`${month}-15T12:00:00`); d.setMonth(d.getMonth() + by); return toLocalDateStr(d).slice(0, 7); };
const clockTime = (iso: string) => { const d = new Date(iso); return formatTime(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`); };

interface FirmViewProps {
  firm: MyFirm;
  source: FirmSource;
  onFirm: (firm: MyFirm) => void;
  /** After leaving or closing it. */
  onGone: (text: string) => void;
}

const FirmView: React.FC<FirmViewProps> = ({ firm, source, onFirm, onGone }) => {
  const thisMonth = toLocalDateStr().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [page, setPage] = useState<FirmPage | null>(null);
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState<'invite' | 'rename' | 'end' | 'new task' | { person: string } | { task: TaskType } | null>(null);
  const [failed, setFailed] = useState('');
  const asked = useRef(0);
  const owner = firm.role === 'owner';
  const list = currentRates(firm.rates);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    const { data, error } = await source.month(month);
    if (mine !== asked.current) return; // A later month was asked for
    setProblem(error ?? '');
    if (data && !error) setPage(data);
  }, [source, month]);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener('focus', again);
    window.addEventListener('online', again);
    return () => { asked.current++; window.removeEventListener('focus', again); window.removeEventListener('online', again); };
  }, [load]);

  const shown = page?.month === month ? page : null;
  const totals = shown?.totals;
  const person = open && typeof open === 'object' && 'person' in open ? shown?.people?.find((p) => p.email === open.person) : undefined;
  const close = () => { setFailed(''); setOpen(null); };
  /** Saves the firm's list. Resolves to what went wrong, if anything. */
  const change = async (next: Parameters<FirmSource['update']>[0]) => {
    const { data, error } = await source.update(next);
    setFailed(error ?? '');
    if (error || !data) return error;
    onFirm(data.firm);
    setOpen(null);
  };
  const saveTasks = (tasks: TaskType[], roundUp = list.roundUp) => void change({ tasks, roundUp });

  return (
    <div className="max-w-3xl mx-auto text-ink">
      <header className="mb-6">
        <h1 className="title break-words">{firm.name}</h1>
        <p className="text-dim break-words">{owner ? 'You own this firm' : `Owned by ${firm.owner}`}, {firm.people === 1 ? '1 person' : `${firm.people} people`}</p>
      </header>

      <div className="flex items-center justify-between gap-2 mb-3">
        <button type="button" aria-label="Previous month" onClick={() => setMonth(move(month, -1))} className="btn-icon bg-raise"><ChevronLeft className="w-5 h-5" /></button>
        <h2 aria-live="polite" className="heading">{monthName(month)}</h2>
        <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(move(month, 1))} className="btn-icon bg-raise"><ChevronRight className="w-5 h-5" /></button>
      </div>

      {problem && (
        <div className="group-list mb-4"><div className="flex items-center justify-between gap-4 px-4 py-3">
          <p role="alert" className="text-dim">{problem}</p>
          <button type="button" onClick={() => void load()} className="btn btn-quiet btn-small shrink-0">Try again</button>
        </div></div>
      )}
      {totals !== null && (
        <dl className="group-list tabular-nums" aria-busy={!shown}>
          {([['Brought in', totals && formatMoney(totals.earned)], ['Expenses', totals && formatMoney(totals.spent)], ['Hours', totals && durationText(totals.minutes)]] as const).map(([name, value]) => (
            <div key={name} className="flex items-baseline justify-between gap-4 px-4 py-3.5"><dt className="text-dim">{name}</dt><dd className="text-lg font-semibold">{value ?? '...'}</dd></div>
          ))}
        </dl>
      )}
      {totals === null && <div className="group-list"><p className="text-dim px-4 py-5">Totals appear once three people have earned something this month. With fewer, the total would give away what someone else earned.</p></div>}
      <p className="note mt-3 px-1">Counts finished tasks and expenses marked Firm. Appointments and bonuses aren't included.</p>

      {owner && (
        <section aria-labelledby="firm-people" className="mt-10">
          <div className="flex items-end justify-between gap-4 mb-3">
            <div className="min-w-0"><h2 id="firm-people" className="heading">People</h2><p className="note">Only you see this part</p></div>
            <button type="button" onClick={() => setOpen('invite')} className="btn btn-small shrink-0"><Plus className="w-5 h-5" />Invite someone</button>
          </div>
          <ul className="group-list">
            {shown?.people?.map((p) => (
              <li key={p.email}>
                <button type="button" onClick={() => setOpen({ person: p.email })} className="row-press w-full flex items-center justify-between gap-4 min-h-[64px] px-4 py-2.5 text-left tabular-nums">
                  <span className="min-w-0"><span className="block font-semibold break-words">{p.name}</span>{' '}
                    <span className="note block">{[p.owner && 'You', !p.active && 'Left', durationText(p.minutes), p.spent !== 0 && `${formatMoney(p.spent)} expenses`].filter(Boolean).join(', ')}</span></span>{' '}
                  <span className="font-semibold shrink-0">{formatMoney(p.earned)}</span>
                </button>
              </li>
            ))}
            {!shown && <li className="text-dim px-4 py-5">{problem ? 'Not available right now' : 'Loading...'}</li>}
          </ul>
          {!!shown?.invites?.length && (
            <>
              <h3 className="font-semibold mt-6 mb-2 px-1">Waiting to join</h3>
              <ul className="group-list">
                {shown.invites.map((i) => <Waiting key={i.id} invite={i} source={source} onDone={() => void load()} />)}
              </ul>
            </>
          )}
        </section>
      )}

      <section aria-labelledby="firm-tasks" className="mt-10">
        <div className="flex items-center justify-between gap-4 mb-3">
          <div className="min-w-0"><h2 id="firm-tasks" className="heading">Tasks and rates</h2><p className="note">{owner ? 'The same for everyone in the firm' : `Set by ${firm.owner}`}</p></div>
          {owner && <button type="button" onClick={() => setOpen('new task')} className="btn btn-quiet btn-small shrink-0"><Plus className="w-5 h-5" />Add task</button>}
        </div>
        <div className="group-list">
          {list.tasks.map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-2.5">
              <div className="min-w-0"><p className="font-semibold break-words">{t.name}</p><p className="note tabular-nums">{formatMoney(t.rate)} an hour</p></div>
              {owner && <button type="button" aria-label={`Edit ${t.name}`} onClick={() => setOpen({ task: t })} className="btn btn-quiet btn-small">Edit</button>}
            </div>
          ))}
          {!list.tasks.length && <p className="text-dim px-4 py-5">{owner ? 'Add the tasks your firm is paid by the hour for. Nobody can clock firm work until you do.' : `${firm.owner} hasn't added any tasks yet.`}</p>}
          {owner ? (
            <label className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-3 cursor-pointer">
              <span className="min-w-0"><span id="firm-round" className="block font-semibold">Round up to 6 minutes</span><span id="firm-round-note" className="note block">50 minutes counts as 54. For tasks started from now on.</span></span>
              <input type="checkbox" role="switch" aria-labelledby="firm-round" aria-describedby="firm-round-note" className="switch" checked={list.roundUp} onChange={(e) => saveTasks(list.tasks, e.target.checked)} />
            </label>
          ) : list.roundUp && <p className="note px-4 py-3">Time is rounded up to 6-minute steps.</p>}
        </div>
        {failed && !open && <p role="alert" className="text-danger mt-3">{failed}</p>}
      </section>

      <div className="flex flex-wrap gap-3 mt-10">
        {owner && <button type="button" onClick={() => setOpen('rename')} className="btn btn-quiet btn-small">Rename firm</button>}
        <button type="button" onClick={() => setOpen('end')} className="btn btn-danger btn-small">{owner ? 'Close firm' : 'Leave firm'}</button>
      </div>

      {open === 'invite' && <Invite firm={firm} source={source} onClose={() => { close(); void load(); }} />}
      {open === 'rename' && <NameFirm title="Rename firm" action="Save" name={firm.name} onSave={(name) => change({ name })} onClose={close} />}
      {open === 'end' && (
        <Confirm
          title={owner ? `Close ${firm.name}?` : `Leave ${firm.name}?`} action={owner ? 'Yes, close' : 'Yes, leave'} onClose={close}
          text={owner
            ? "Sharing ends for everyone, and this page and its records are deleted. Everybody keeps their own entries. This can't be undone."
            : `${firm.name} keeps the work you've finished for it. Your entries stay in your account. A task that is still running won't count, so finish it first.`}
          run={async () => {
            const { error } = await (owner ? source.close() : source.leave());
            if (!error) onGone(`${owner ? 'You closed' : 'You left'} ${firm.name}. Your entries are still in your account.`);
            return error;
          }}
        />
      )}
      {(open === 'new task' || (open && typeof open === 'object' && 'task' in open)) && (
        <TaskTypeForm
          type={typeof open === 'object' ? open.task : undefined} types={list.tasks} problem={failed} onClose={close}
          onSave={(t) => saveTasks(list.tasks.some((x) => x.id === t.id) ? list.tasks.map((x) => (x.id === t.id ? t : x)) : [...list.tasks, t])}
          onRemove={(id) => saveTasks(list.tasks.filter((x) => x.id !== id))}
        />
      )}
      {person && <Person person={person} firm={firm} month={month} source={source} onClose={close} onRemoved={() => { close(); void load(); onFirm({ ...firm, people: firm.people - 1 }); }} />}
    </div>
  );
};

interface ConfirmProps { title: string; text: string; action: string; run: () => Promise<string | undefined>; onClose: () => void }
const Confirm: React.FC<ConfirmProps> = ({ title, text, action, run, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => { setBusy(true); const problem = await run(); setBusy(false); setError(problem ?? ''); };
  return (
    <Dialog title={title} onClose={onClose} keepOpen>
      <p className="text-dim mb-5">{text}</p>
      {error && <p role="alert" className="text-danger mb-4">{error}</p>}
      <div className="flex gap-3">
        <button type="button" disabled={busy} onClick={onClose} className="btn btn-quiet flex-1">Cancel</button>
        <button type="button" disabled={busy} onClick={() => void go()} className="btn btn-danger flex-1">{action}</button>
      </div>
    </Dialog>
  );
};

const Waiting: React.FC<{ invite: FirmInvite; source: FirmSource; onDone: () => void }> = ({ invite, source, onDone }) => {
  const [error, setError] = useState('');
  const name = invite.email ?? 'Invitation link';
  const cancel = async () => { const r = await source.cancelInvite(invite.id); setError(r.error ?? ''); if (!r.error) onDone(); };
  return (
    <li className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-2.5">
      <div className="min-w-0"><p className="font-semibold break-words">{name}</p><p className="note">{error || `Works until ${shortDate(toLocalDateStr(new Date(invite.expiresAt)))}`}</p></div>
      <button type="button" aria-label={`Cancel ${name}`} onClick={() => void cancel()} className="btn btn-quiet btn-small">Cancel</button>
    </li>
  );
};

const Invite: React.FC<{ firm: MyFirm; source: FirmSource; onClose: () => void }> = ({ firm, source, onClose }) => {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ link: string; to?: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const invite = async (to?: string) => {
    setBusy(true);
    const { data, error: problem } = await source.invite(to);
    setBusy(false);
    setError(problem ?? '');
    if (data && !problem) setSent({ link: window.location.origin + data.path, to, emailed: data.emailed });
  };
  const send = (e: React.FormEvent) => { e.preventDefault(); if (email.trim()) void invite(email.trim()); else setError('Enter their email, or get a link instead.'); };

  if (sent) {
    return (
      <Dialog title={sent.emailed ? 'Invitation sent' : 'Invitation link'} onClose={onClose} keepOpen>
        <p className="text-dim mb-5 break-words">{sent.emailed ? `We emailed ${sent.to}. You can also send them this link yourself.` : `${sent.to ? "The email couldn't be sent, so send them this link yourself. " : 'Send this to the person you want to invite. '}It works for one person, for 7 days.`}</p>
        <label htmlFor="invite-link" className="label">Invitation link</label>
        <input id="invite-link" readOnly value={sent.link} onFocus={(e) => e.target.select()} className="input mb-4" />
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="btn btn-quiet flex-1">Done</button>
          <button type="button" onClick={() => navigator.clipboard.writeText(sent.link).then(() => setCopied(true), () => setCopied(false))} className="btn flex-1">{copied ? 'Copied' : 'Copy link'}</button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Invite someone" onClose={onClose} keepOpen>
      <form onSubmit={send} noValidate className="space-y-5">
        <p className="text-dim break-words">They use their own Halo account and see what is shared before they join {firm.name}.</p>
        <div>
          <label htmlFor="invite-email" className="label">Their email</label>
          <input id="invite-email" type="email" inputMode="email" autoComplete="off" className="input" value={email} onChange={(e) => { setError(''); setEmail(e.target.value); }} />
        </div>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={busy} onClick={() => void invite()} className="btn btn-quiet flex-1">Get a link</button>
          <button type="submit" disabled={busy} className="btn flex-1">Send email</button>
        </div>
      </form>
    </Dialog>
  );
};

const Person: React.FC<{ person: PersonMonth; firm: MyFirm; month: string; source: FirmSource; onClose: () => void; onRemoved: () => void }> = ({ person: p, firm, month, source, onClose, onRemoved }) => {
  const [removing, setRemoving] = useState(false);
  if (removing) {
    return (
      <Confirm
        title={`Remove ${p.name}?`} action="Yes, remove" onClose={() => setRemoving(false)}
        text={`They stop clocking for ${firm.name}. It keeps the work they've finished, and they keep their own account.`}
        run={async () => { const { error } = await source.remove(p.email); if (!error) onRemoved(); return error; }}
      />
    );
  }
  return (
    <Dialog title={p.name} onClose={onClose}>
      <p className="note -mt-4 mb-4 break-all">{p.email}</p>
      <p className="heading tabular-nums mb-5">{monthName(month)}: {durationText(p.minutes)}, {formatMoney(p.earned)}</p>
      <h3 className="font-semibold mb-2">Tasks</h3>
      <ul className="rounded-[20px] bg-raise divide-y divide-line tabular-nums mb-5">
        {p.tasks.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-4 px-4 py-2.5">
            <div className="min-w-0"><p className="font-semibold break-words">{t.task}</p>{t.client && <p className="break-words">{t.client}</p>}
              <p className="note">{shortDate(t.date)}, {clockTime(t.startedAt)} to {clockTime(t.finishedAt)}, {durationText(t.minutes)}</p></div>
            <p className="font-semibold shrink-0">{formatMoney(t.amount)}</p>
          </li>
        ))}
        {!p.tasks.length && <li className="text-dim px-4 py-4">No firm tasks this month.</li>}
      </ul>
      {p.expenses.length > 0 && (
        <>
          <h3 className="font-semibold mb-2">Expenses</h3>
          <ul className="rounded-[20px] bg-raise divide-y divide-line tabular-nums mb-5">
            {p.expenses.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-4 px-4 py-2.5">
                <div className="min-w-0"><p className="font-semibold break-words">{e.name}</p><p className="note">{shortDate(e.date)}, {e.category}</p></div>
                <p className="font-semibold shrink-0">{formatMoney(e.amount)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {!p.owner && <p className="note mb-5">{p.active ? `Only ${p.name} can change these entries.` : `${p.name} has left. This is their work as it was then.`}</p>}
      {p.active && !p.owner && <button type="button" onClick={() => setRemoving(true)} className="btn btn-danger w-full">Remove from firm</button>}
    </Dialog>
  );
};

export default FirmView;
