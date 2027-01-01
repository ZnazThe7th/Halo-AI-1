import React, { useState } from 'react';
import { Users } from 'lucide-react';
import { firmApi } from '../services/apiService';
import type { MyFirm } from '../shared/firm';
import Dialog from './Dialog';

interface NameFirmProps { title: string; action: string; name?: string; note?: string; onSave: (name: string) => Promise<string | undefined>; onClose: () => void }

/** Naming a firm, at the start or later. `onSave` resolves to what went wrong, if anything. */
export const NameFirm: React.FC<NameFirmProps> = ({ title, action, name: before = '', note, onSave, onClose }) => {
  const [name, setName] = useState(before);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Enter the firm's name.");
    setBusy(true);
    const problem = await onSave(name.trim());
    setBusy(false);
    setError(problem ?? '');
  };
  return (
    <Dialog title={title} onClose={onClose} keepOpen>
      <form onSubmit={(e) => void save(e)} noValidate className="space-y-5">
        <div>
          <label htmlFor="firm-name" className="label">Firm's name</label>
          <input id="firm-name" type="text" autoComplete="organization" maxLength={80} className="input" value={name} onChange={(e) => { setError(''); setName(e.target.value); }} />
        </div>
        {note && <p className="note">{note}</p>}
        {error && <p role="alert" className="text-danger">{error}</p>}
        <div className="flex gap-3 pt-2">
          <button type="button" disabled={busy} onClick={onClose} className="btn btn-quiet flex-1">Cancel</button>
          <button type="submit" disabled={busy} className="btn flex-1">{busy ? 'Saving...' : action}</button>
        </div>
      </form>
    </Dialog>
  );
};

interface FirmSettingsProps { firm: MyFirm | null; prepare: () => Promise<unknown>; onStarted: (firm: MyFirm) => void; onOpen: () => void }

const FirmSettings: React.FC<FirmSettingsProps> = ({ firm, prepare, onStarted, onOpen }) => {
  const [naming, setNaming] = useState(false);
  const start = async (name: string) => {
    await prepare(); // The firm starts with the tasks saved so far
    const { data, error } = await firmApi.start(name);
    if (error || !data) return error;
    onStarted(data.firm);
  };
  return (
    <section id="firm" aria-labelledby="firm-title" className="mb-12">
      <h2 id="firm-title" className="text-xl font-bold text-zinc-900 dark:text-white uppercase tracking-wide flex items-center gap-2 mb-4"><Users className="w-5 h-5 text-orange-700 dark:text-orange-600" /> Firm</h2>
      <div className="group-list text-ink">
        <div className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-3">
          <div className="min-w-0">
            <p className="font-semibold break-words">{firm ? firm.name : 'Work with a team?'}</p>
            <p className="note">{firm ? (firm.role === 'owner' ? 'You own this firm' : `Owned by ${firm.owner}`) : "Clock tasks and expenses together, and see what the firm brings in. What's personal stays yours."}</p>
          </div>
          <button type="button" onClick={() => (firm ? onOpen() : setNaming(true))} className="btn btn-quiet btn-small shrink-0">{firm ? 'Open' : 'Start a firm'}</button>
        </div>
      </div>
      {naming && (
        <NameFirm
          title="Start a firm" action="Start firm" onSave={start} onClose={() => setNaming(false)}
          note="You'll see each person's firm work and pay. They'll see only the firm's totals, in months when at least three people have earned something. In a small firm, people may still guess roughly what others earn."
        />
      )}
    </section>
  );
};

export default FirmSettings;
