import React, { useCallback, useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { listCopies, type DailyCopy } from '../services/apiService';
import Dialog from './Dialog';

const when = (c: DailyCopy) => new Date(c.createdAt).toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The way back after a mistake. `onRestore` resolves to what went wrong, if anything. */
const DailyCopies: React.FC<{ onRestore: (id: string) => Promise<string | undefined> }> = ({ onRestore }) => {
  const [copies, setCopies] = useState<DailyCopy[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<DailyCopy | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data } = await listCopies();
    setFailed(!data);
    if (data) setCopies(data);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const restore = async () => {
    setBusy(true);
    const problem = await onRestore(chosen!.id);
    setBusy(false);
    setError(problem ?? '');
    if (problem) return;
    setChosen(null);
    void load();
  };

  return (
    <section id="daily-copies" aria-labelledby="daily-copies-title" className="mb-12">
      <h2 id="daily-copies-title" className="text-xl font-bold text-zinc-900 dark:text-white uppercase tracking-wide flex items-center gap-2 mb-2"><History className="w-5 h-5 text-orange-700 dark:text-orange-600" /> Daily copies</h2>
      <p className="note mb-4">Halo keeps a copy before your first change each day, for 7 days. Use one to undo a mistake.</p>
      <div className="group-list text-ink">
        {copies?.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-2.5">
            <div className="min-w-0 tabular-nums"><p className="font-semibold">{when(c)}</p><p className="note break-words">{c.label}</p></div>
            <button type="button" aria-label={`Restore ${when(c)}`} onClick={() => { setError(''); setChosen(c); }} className="btn btn-quiet btn-small">Restore</button>
          </div>
        ))}
        {copies?.length === 0 && <p className="text-dim px-4 py-5">Your first copy is made the next time you change something.</p>}
        {failed && (
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <p role="alert" className="text-dim">Your copies couldn't be loaded.</p>
            <button type="button" onClick={() => void load()} className="btn btn-quiet btn-small">Try again</button>
          </div>
        )}
        {!copies && !failed && <p role="status" className="text-dim px-4 py-5">Loading...</p>}
      </div>
      {chosen && (
        <Dialog title="Go back to this copy?" onClose={() => { if (!busy) setChosen(null); }} keepOpen>
          <p className="font-semibold">{when(chosen)}</p>
          <p className="note mb-4">{chosen.label}</p>
          <p className="text-dim mb-5">Everything you changed after that goes back to how it was. Online bookings and ratings from customers stay, and so does work for a shared firm. Halo keeps a copy of how things are now, so you can undo this.</p>
          {error && <p role="alert" className="text-danger mb-4">{error}</p>}
          <div className="flex gap-3">
            <button type="button" disabled={busy} onClick={() => setChosen(null)} className="btn btn-quiet flex-1">Cancel</button>
            <button type="button" disabled={busy} onClick={() => void restore()} className="btn flex-1">{busy ? 'Restoring...' : 'Restore'}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
};

export default DailyCopies;
