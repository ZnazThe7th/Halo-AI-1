import React, { useState } from 'react';
import { Handshake } from 'lucide-react';
import { teamApi } from '../services/apiService';
import type { MyTeam } from '../shared/team';
import Dialog from './Dialog';

interface NameTeamProps { title: string; action: string; name?: string; note?: string; onSave: (name: string) => Promise<string | undefined>; onClose: () => void }

/** Naming a team, at the start or later. `onSave` resolves to what went wrong, if anything. */
export const NameTeam: React.FC<NameTeamProps> = ({ title, action, name: before = '', note, onSave, onClose }) => {
  const [name, setName] = useState(before);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Enter the team's name.");
    setBusy(true);
    const problem = await onSave(name.trim());
    setBusy(false);
    setError(problem ?? '');
  };
  return (
    <Dialog title={title} onClose={onClose} keepOpen>
      <form onSubmit={(e) => void save(e)} noValidate className="space-y-5">
        <div>
          <label htmlFor="team-name" className="label">Team's name</label>
          <input id="team-name" type="text" autoComplete="organization" maxLength={80} className="input" value={name} onChange={(e) => { setError(''); setName(e.target.value); }} />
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

interface TeamSettingsProps { team: MyTeam | null; prepare: () => Promise<unknown>; onStarted: (team: MyTeam) => void; onOpen: () => void }

const TeamSettings: React.FC<TeamSettingsProps> = ({ team, prepare, onStarted, onOpen }) => {
  const [naming, setNaming] = useState(false);
  const start = async (name: string) => {
    await prepare(); // The team starts with the tasks saved so far
    const { data, error } = await teamApi.start(name);
    if (error || !data) return error;
    onStarted(data.team);
  };
  return (
    <section id="team" aria-labelledby="team-title" className="mb-12">
      <h2 id="team-title" className="text-xl font-bold text-zinc-900 dark:text-white uppercase tracking-wide flex items-center gap-2 mb-4"><Handshake className="w-5 h-5 text-orange-700 dark:text-orange-600" /> Team</h2>
      <div className="group-list text-ink">
        <div className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-3">
          <div className="min-w-0">
            <p className="font-semibold break-words">{team ? team.name : 'Work with a team?'}</p>
            <p className="note">{team ? (team.role === 'owner' ? 'You own this team' : `Owned by ${team.owner}`) : "Clock tasks and expenses together, and see what the team brings in. What's personal stays yours."}</p>
          </div>
          <button type="button" onClick={() => (team ? onOpen() : setNaming(true))} className="btn btn-quiet btn-small shrink-0">{team ? 'Open' : 'Start a team'}</button>
        </div>
      </div>
      {naming && (
        <NameTeam
          title="Start a team" action="Start team" onSave={start} onClose={() => setNaming(false)}
          note="You'll see what each person clocks for the team, and their pay. They'll see only the team's totals, in months when at least three people have earned something. In a small team, people may still guess roughly what others earn."
        />
      )}
    </section>
  );
};

export default TeamSettings;
