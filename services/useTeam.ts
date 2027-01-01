/** The shared team the signed-in person belongs to. A copy stays on the device, so the clock knows the team's rates offline. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MyTeam } from '../shared/team';
import { teamApi } from './apiService';

const REFRESH_MS = 5 * 60_000;
const keyFor = (email: string) => `halo_team_${email}`;

function kept(email: string): MyTeam | null {
  try { const f = JSON.parse(localStorage.getItem(keyFor(email)) ?? 'null'); return f?.id && Array.isArray(f.rates) && f.rates.length ? f : null; } catch { return null; }
}

/** `onEnded` is called when the team was closed, or its owner removed this person. */
export function useTeam(email: string | null, onEnded: (name: string) => void) {
  const [team, setTeam] = useState<MyTeam | null>(null);
  const current = useRef<MyTeam | null>(null);
  const ended = useRef(onEnded);
  ended.current = onEnded;

  const adopt = useCallback((next: MyTeam | null) => {
    if (!email) return;
    try { if (next) localStorage.setItem(keyFor(email), JSON.stringify(next)); else localStorage.removeItem(keyFor(email)); } catch { /* Storage is full or blocked: it is fetched again next time */ }
    if (JSON.stringify(next) === JSON.stringify(current.current)) return;
    current.current = next;
    setTeam(next);
  }, [email]);

  const refresh = useCallback(async () => {
    const before = current.current;
    const { data, error } = await teamApi.get();
    if (error || !data || current.current !== before) return; // Something newer happened meanwhile
    adopt(data.team);
    if (before && !data.team) ended.current(before.name);
  }, [adopt]);

  useEffect(() => {
    if (!email) return;
    current.current = kept(email);
    setTeam(current.current);
    void refresh();
    const onFocus = () => void refresh();
    const timer = setInterval(onFocus, REFRESH_MS);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
      current.current = null;
      setTeam(null);
    };
  }, [email, refresh]);

  return { team, adopt, refresh };
}
