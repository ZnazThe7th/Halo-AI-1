/** Connecting a person's own Claude: /connect. Claude opens it with a request. Without one it shows the address and the connection. */
import React, { useEffect, useState } from 'react';
import { claudeApi, type ClaudeConnection } from '../services/apiService';
import Dialog from './Dialog';

interface Props { email: string | null; onSignIn: () => void; onClose: () => void }

const STEPS = ['On a computer, open claude.ai and go to Settings, then Connectors.', 'Choose Add, then Add custom connector.', 'Paste Halo’s address, choose Add, then Connect.'];
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const Part: React.FC<{ title: string; items: string[] }> = ({ title, items }) => (
  <>
    <h3 className="font-semibold mb-1">{title}</h3>
    <ul className="list-disc pl-5 mb-4 text-dim space-y-1">{items.map((i) => <li key={i}>{i}</li>)}</ul>
  </>
);

/** What the person agrees to before Claude gets in. */
const Ask: React.FC<Props & { search: string }> = ({ search, email, onSignIn, onClose }) => {
  const [valid, setValid] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void claudeApi.check(search).then((r) => { if (r.error) setError(r.error); else setValid(true); }); }, [search]);
  const answer = async (allow: boolean) => {
    setBusy(true);
    const { data, error: problem } = await claudeApi.answer(Object.fromEntries(new URLSearchParams(search)), allow);
    if (data) window.location.assign(data.redirect); else { setBusy(false); setError(problem!); }
  };

  if (!valid) {
    return (
      <Dialog title="Connect Claude" onClose={onClose} keepOpen>
        {error ? <p role="alert" className="text-dim mb-6">{error}</p> : <p role="status" className="text-dim mb-6">Loading...</p>}
        <button type="button" onClick={onClose} className="btn btn-quiet w-full">Go to Halo</button>
      </Dialog>
    );
  }
  return (
    <Dialog title="Connect Claude?" onClose={() => void answer(false)} keepOpen>
      <p className="note mb-4">For now this is a test. Claude can only show a card that changes nothing.</p>
      <Part title="Claude will see" items={['Your calendar and client names', 'Your tasks, earnings and expenses']} />
      <Part title="Claude won’t see" items={['Phone numbers, emails and notes', 'What other people in your team do']} />
      <p className="text-dim mb-4">It can prepare changes, and you confirm each one.</p>
      <p className="note mb-4">What it looks up stays in your Claude chats. Claude’s privacy settings decide if they’re used for training.</p>
      {email && <p className="note mb-4 break-words">You’re signed in as {email}.</p>}
      {error && <p role="alert" className="text-danger mb-4">{error}</p>}
      <div className="flex flex-wrap-reverse gap-3">
        <button type="button" disabled={busy} onClick={() => void answer(false)} className="btn btn-quiet flex-1">Cancel</button>
        {email
          ? <button type="button" disabled={busy} onClick={() => void answer(true)} className="btn flex-1">{busy ? 'Connecting...' : 'Connect'}</button>
          : <button type="button" disabled={busy} onClick={onSignIn} className="btn flex-1">Sign in</button>}
      </div>
    </Dialog>
  );
};

/** Halo's address for Claude, and the way out. */
const Manage: React.FC<Props> = ({ email, onSignIn, onClose }) => {
  const [claude, setClaude] = useState<ClaudeConnection | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = async () => { const r = await claudeApi.get(); setError(r.error ?? ''); if (!r.error) setClaude(r.data!); };
  useEffect(() => { if (email) void load(); }, [email]);
  const disconnect = async () => {
    setBusy(true);
    const r = await claudeApi.disconnect();
    setBusy(false);
    if (r.error) return setError(r.error);
    setAsking(false);
    await load();
  };

  if (!email) {
    return (
      <Dialog title="Connect Claude" onClose={onClose}>
        <p className="text-dim mb-6">Sign in to Halo first.</p>
        <button type="button" onClick={onSignIn} className="btn w-full">Sign in</button>
      </Dialog>
    );
  }
  if (asking) {
    return (
      <Dialog key="ask" title="Disconnect Claude?" onClose={() => setAsking(false)} keepOpen>
        <p className="text-dim mb-6">Claude can’t open Halo any more, starting now. What it already looked up stays in your Claude chats.</p>
        {error && <p role="alert" className="text-danger mb-4">{error}</p>}
        <div className="flex gap-3">
          <button type="button" disabled={busy} onClick={() => setAsking(false)} className="btn btn-quiet flex-1">Keep it</button>
          <button type="button" disabled={busy} onClick={() => void disconnect()} className="btn btn-danger flex-1">Disconnect</button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog key="show" title="Connect Claude" onClose={onClose}>
      {!claude && !error && <p role="status" className="text-dim">Loading...</p>}
      {error && <><p role="alert" className="text-danger mb-4">{error}</p><button type="button" onClick={() => void load()} className="btn btn-quiet">Try again</button></>}
      {claude && (
        <>
          <p role="status" className="font-semibold mb-5">{claude.connected ? `Connected. Last used ${when(claude.connected.lastUsed)}.` : 'Not connected'}</p>
          <label htmlFor="claude-address" className="label">Halo’s address for Claude</label>
          <div className="flex gap-3">
            <input id="claude-address" readOnly value={claude.address} onFocus={(e) => e.target.select()} className="input flex-1 min-w-0" />
            <button type="button" onClick={() => navigator.clipboard.writeText(claude.address).then(() => setCopied(true), () => setCopied(false))} className="btn shrink-0">{copied ? 'Copied' : 'Copy'}</button>
          </div>
          <ol className="space-y-2.5 my-5">
            {STEPS.map((text, i) => <li key={text} className="flex gap-3"><span aria-hidden="true" className="shrink-0 w-6 h-6 rounded-full bg-quiet text-[0.8125rem] font-semibold flex items-center justify-center tabular-nums">{i + 1}</span><span className="min-w-0">{text}</span></li>)}
          </ol>
          <p className="note">The address isn’t secret. Nobody gets in without signing in to Halo.</p>
          {claude.connected && <button type="button" onClick={() => setAsking(true)} className="btn btn-danger w-full mt-7">Disconnect</button>}
        </>
      )}
    </Dialog>
  );
};

const ConnectClaude: React.FC<Props & { search: string }> = (props) => (props.search ? <Ask {...props} /> : <Manage {...props} />);
export default ConnectClaude;
