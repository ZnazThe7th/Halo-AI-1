/** What someone sees after opening an invitation to a team: /join/:token */
import React, { useEffect, useState } from 'react';
import { teamApi } from '../services/apiService';
import type { MyTeam } from '../shared/team';
import Dialog from './Dialog';

interface InvitationProps { token: string; email: string | null; onSignIn: () => void; onJoined: (team: MyTeam) => void; onClose: () => void }

const Invitation: React.FC<InvitationProps> = ({ token, email, onSignIn, onJoined, onClose }) => {
  const [invite, setInvite] = useState<{ team: string; owner: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void teamApi.invitation(token).then(({ data, error: problem }) => { if (problem || !data) setError(problem!); else setInvite(data); }); }, [token]);

  const join = async () => {
    setBusy(true);
    const { data, error: problem } = await teamApi.join(token);
    setBusy(false);
    if (problem || !data) setError(problem!); else onJoined(data.team);
  };

  if (!invite) {
    return (
      <Dialog title={error ? 'Invitation' : 'Opening your invitation'} onClose={onClose} keepOpen>
        {error ? <p role="alert" className="text-dim mb-6">{error}</p> : <p role="status" className="text-dim mb-6">Loading...</p>}
        <button type="button" onClick={onClose} className="btn btn-quiet w-full">Go to Halo</button>
      </Dialog>
    );
  }
  return (
    <Dialog title={`Join ${invite.team}`} onClose={onClose} keepOpen>
      <p className="text-dim mb-5 break-words">{invite.owner} invited you to clock your tasks and expenses for {invite.team}. You keep your own account.</p>
      <h3 className="font-semibold mb-1 break-words">{invite.owner} will see</h3>
      <ul className="list-disc pl-5 mb-5 text-dim space-y-1">
        <li>Tasks you clock for the team from now on, with the client or case, times and pay</li>
        <li>Expenses you mark as the team's</li>
        <li>Your name and email</li>
      </ul>
      <h3 className="font-semibold mb-1 break-words">{invite.owner} won't see</h3>
      <ul className="list-disc pl-5 mb-5 text-dim space-y-1">
        <li>Anything you mark Personal</li>
        <li>Anything from before you join</li>
        <li>Your appointments, clients and notes</li>
      </ul>
      <p className="note mb-5">Other people in the team see its totals, and not who earned what.</p>
      {email && <p className="note mb-5 break-all">You're signed in as {email}.</p>}
      {error && <p role="alert" className="text-danger mb-4">{error}</p>}
      {/* When they don't fit side by side, the main button goes on top */}
      <div className="flex flex-wrap-reverse gap-3">
        <button type="button" disabled={busy} onClick={onClose} className="btn btn-quiet flex-1">Not now</button>
        {email
          ? <button type="button" disabled={busy} onClick={() => void join()} className="btn flex-1">{busy ? 'Joining...' : 'Join'}</button>
          : <button type="button" onClick={onSignIn} className="btn flex-1">Sign in or create an account</button>}
      </div>
    </Dialog>
  );
};

export default Invitation;
