/** Halo's assistant: questions, answers, and cards that change something only when Confirm is tapped. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Loader2, Sparkles } from 'lucide-react';
import { askAi, getBusyTimes } from '../services/apiService';
import { Conversation, type Prepared } from '../services/assistant';
import type { Change, World } from '../shared/assistant';
import Dialog from './Dialog';

const IDEAS = ["What's my day like?", 'When am I free tomorrow?', 'How much have I earned this month?'];
const BUSY_MS = 60_000;
const FAILED = "Halo's assistant could not answer just now. Please try again.";

type Item = { id: string } & (
  | { kind: 'me'; text: string }
  | { kind: 'halo'; text: string }
  | { kind: 'problem'; text: string; question?: string }
  | { kind: 'card'; prepared: Prepared; state: 'open' | 'confirmed' | 'cancelled' | 'changed' | 'replaced'; result?: string }
);
type NewItem = Item extends infer I ? I extends Item ? Omit<I, 'id'> : never : never;

interface AssistantProps {
  open: boolean;
  onClose: () => void;
  /** Without an account there is nobody to answer for. */
  signedIn: boolean;
  onSignIn: () => void;
  hideNames: boolean;
  account: World['account'];
  team: World['team'];
  /** Makes a confirmed change with the same code as the buttons. Returns what to add to "Done". */
  onConfirm: (change: Change) => string | void;
}

/** Stays in place while closed, so the conversation is still there when it opens again. */
const Assistant: React.FC<AssistantProps> = ({ open, onClose, signedIn, onSignIn, hideNames, account, team, onConfirm }) => {
  const [items, setItems] = useState<Item[]>([]);
  const [typed, setTyped] = useState('');
  const [thinking, setThinking] = useState(false);
  const busy = useRef<{ at: number; times: World['busy'] }>({ at: 0, times: null });
  const latest = useRef({ account, team });
  latest.current = { account, team };
  const decidedCards = useRef(new Set<string>());
  const log = useRef<HTMLDivElement>(null);

  // Turning hidden names on or off starts again, so nothing said before is sent the other way
  const chat = useMemo(() => new Conversation(
    () => ({ ...latest.current, busy: busy.current.times, now: new Date(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    () => hideNames, askAi), [hideNames]);
  useEffect(() => { setItems([]); }, [chat]);

  const add = (...more: NewItem[]) => setItems((now) => [...now, ...more.map((m) => ({ ...m, id: crypto.randomUUID() }) as Item)]);
  const readBusy = async () => {
    if (Date.now() - busy.current.at < BUSY_MS) return;
    const { data, error } = await getBusyTimes();
    busy.current = { at: error ? 0 : Date.now(), times: !error && data?.checked ? data.busy : null };
  };
  useEffect(() => { if (open && signedIn) void readBusy(); }, [open, signedIn]);
  useEffect(() => {
    if (open && items.length) log.current?.scrollTo({ top: log.current.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [items, thinking, open]);

  const send = async (question: string) => {
    const text = question.trim();
    if (!text || thinking) return;
    setTyped('');
    setItems((now) => now.filter((i) => i.kind !== 'problem'));
    add({ kind: 'me', text });
    setThinking(true);
    try {
      await readBusy();
      const reply = await chat.send(text);
      const old = new Set(reply.cards.map((c) => c.replaces));
      setItems((now) => now.map((i) => (i.kind === 'card' && i.state === 'open' && old.has(i.prepared.id) ? { ...i, state: 'replaced' } : i)));
      add(...reply.cards.map((prepared): NewItem => ({ kind: 'card', prepared, state: 'open' })), ...(reply.text ? [{ kind: 'halo' as const, text: reply.text }] : []));
    } catch (e) {
      add({ kind: 'problem', text: (e as Error).message || FAILED, question: text });
    } finally {
      setThinking(false);
    }
  };

  const settle = (prepared: Prepared, state: 'confirmed' | 'cancelled' | 'changed', result?: string) => {
    chat.decided(prepared, state);
    setItems((now) => now.map((i) => (i.kind === 'card' && i.prepared === prepared ? { ...i, state, result } : i)));
    log.current?.focus({ preventScroll: true }); // Not the typing box, which would open the keyboard on a phone
  };
  const decide = (prepared: Prepared, yes: boolean) => {
    if (decidedCards.current.has(prepared.id)) return; // A second quick tap
    decidedCards.current.add(prepared.id);
    if (!yes) return settle(prepared, 'cancelled');
    const now = chat.check(prepared);
    if ('ready' in now) return settle(prepared, 'confirmed', onConfirm(now.ready) || undefined);
    settle(prepared, 'changed');
    add(...('instead' in now
      ? [{ kind: 'halo' as const, text: 'Something changed since then, so nothing was done. Here it is again.' }, { kind: 'card' as const, prepared: now.instead, state: 'open' as const }]
      : [{ kind: 'halo' as const, text: 'Something changed since then, so nothing was done. Ask again if you still want it.' }]));
  };

  if (!open) return null;
  if (!signedIn) {
    return (
      <Dialog title="Ask Halo" onClose={onClose}>
        <p className="mb-3">Ask about your day, clients, tasks and money, or say what to change. Halo shows you each change first, and nothing happens until you confirm it.</p>
        <p className="text-dim mb-6">It needs an account, so it isn't part of the demo.</p>
        <button type="button" onClick={onSignIn} className="btn w-full">Sign in</button>
      </Dialog>
    );
  }
  return (
    <Dialog title="Ask Halo" onClose={onClose} keepOpen tall>
      <div ref={log} role="log" aria-label="Conversation" aria-busy={thinking} tabIndex={0} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 -mx-6 px-6 pt-1 pb-4 outline-offset-[-2px]">
        {!items.length && (
          <div className="space-y-2.5">
            <p className="text-dim mb-4">Ask about your day, clients, tasks and money, or say what to change. Nothing changes until you confirm it.</p>
            {IDEAS.map((idea) => <button key={idea} type="button" onClick={() => send(idea)} className="choice w-full !justify-start px-4 py-3 text-left">{idea}</button>)}
          </div>
        )}
        {items.map((item) => {
          if (item.kind === 'card') return <ChangeCard key={item.id} item={item} onDecide={(yes) => decide(item.prepared, yes)} />;
          if (item.kind === 'me') return <p key={item.id} className="w-fit max-w-[85%] ml-auto rounded-[20px] bg-brand text-black px-4 py-2.5 whitespace-pre-wrap break-words"><span className="sr-only">You: </span>{item.text}</p>;
          if (item.kind === 'halo') return <p key={item.id} className="w-fit max-w-[92%] rounded-[20px] bg-raise px-4 py-2.5 whitespace-pre-wrap break-words"><span className="sr-only">Halo: </span>{item.text}</p>;
          return (
            <div key={item.id} role="alert" className="rounded-[20px] bg-raise px-4 py-3">
              <p className="text-danger break-words">{item.text}</p>
              {item.question && <button type="button" onClick={() => { setItems((now) => now.slice(0, -2)); void send(item.question!); }} className="btn btn-quiet btn-small mt-3">Try again</button>}
            </div>
          );
        })}
        {thinking && <p className="flex items-center gap-2.5 text-dim px-1 py-2"><Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" />Looking…</p>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send(typed); }} className="-mx-6 px-6 pt-3 border-t border-line">
        <div className="flex gap-2">
          <input aria-label="Ask or tell Halo something" type="text" autoComplete="off" enterKeyHint="send" maxLength={1000} placeholder="Ask or tell Halo something" value={typed} onChange={(e) => setTyped(e.target.value)} className="input !rounded-full min-w-0" />
          <button type="submit" aria-label="Send" disabled={thinking || !typed.trim()} className="btn !p-0 w-[52px] h-[52px] shrink-0"><ArrowUp className="w-5 h-5" /></button>
        </div>
        <p className="text-dim text-xs leading-relaxed mt-2.5">What you type and what's needed to answer go to OpenAI.{hideNames ? ' Saved client names are hidden.' : ''} Halo never adds emails, phone numbers or notes.</p>
      </form>
    </Dialog>
  );
};

const CAREFUL = /^(Clashes|You're busy|Outside|This time|Halo couldn't|It hasn't|You already)/;

const ChangeCard: React.FC<{ item: Extract<Item, { kind: 'card' }>; onDecide: (yes: boolean) => void }> = ({ item, onDecide }) => {
  const { title, lines, move, notes } = item.prepared.card;
  const open = item.state === 'open';
  return (
    <section aria-label={title} className={`rounded-[20px] border border-line bg-raise p-4 ${open ? 'step-in' : ''}`}>
      <h3 className="heading mb-1.5">{title}</h3>
      {lines.map((line) => <p key={line} className="break-words">{line}</p>)}
      {move && (
        <div className="mt-2.5">
          <p className="text-dim"><span className="sr-only">From </span>{move.from}</p>
          <ArrowDown aria-hidden className="w-4 h-4 my-1 text-accent" />
          <p className="font-semibold"><span className="sr-only">To </span>{move.to}</p>
        </div>
      )}
      {open && notes.length > 0 && <ul className="mt-3 space-y-1">{notes.map((n) => <li key={n} className={`note ${CAREFUL.test(n) ? '!text-warn' : ''}`}>{n}</li>)}</ul>}
      {open ? (
        <div className="flex gap-2.5 mt-4">
          <button type="button" onClick={() => onDecide(true)} className="btn flex-1">Confirm</button>
          <button type="button" onClick={() => onDecide(false)} className="btn btn-quiet flex-1">Leave as is</button>
        </div>
      ) : (
        <p role="status" className="note mt-3 flex items-center gap-2">
          {item.state === 'confirmed' && <Check className="w-5 h-5 text-accent" />}
          {item.state === 'confirmed' ? `Done.${item.result ? ` ${item.result}` : ''}` : item.state === 'replaced' ? 'Replaced by the card below.' : item.state === 'cancelled' ? 'Nothing was changed.' : 'Out of date. Nothing was changed.'}
        </p>
      )}
    </section>
  );
};

/** The one choice about the assistant, in Settings. */
export const AssistantSettings: React.FC<{ hideNames: boolean; onChange: (hide: boolean) => void }> = ({ hideNames, onChange }) => (
  <section id="assistant" aria-labelledby="assistant-title" className="mb-12">
    <h2 id="assistant-title" className="text-xl font-bold text-zinc-900 dark:text-white uppercase tracking-wide flex items-center gap-2 mb-4"><Sparkles className="w-5 h-5 text-orange-700 dark:text-orange-600" /> Assistant</h2>
    <div className="group-list text-ink">
      <label className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-3 cursor-pointer">
        <span className="min-w-0">
          <span id="hide-names" className="block font-semibold">Hide client names from the AI</span>
          <span id="hide-names-note" className="note block">OpenAI gets "Client 1" instead of names saved in Halo. A name that isn't saved is sent as you type it.</span>
        </span>
        <input type="checkbox" role="switch" aria-labelledby="hide-names" aria-describedby="hide-names-note" className="switch" checked={hideNames} onChange={(e) => onChange(e.target.checked)} />
      </label>
    </div>
  </section>
);

export default Assistant;
