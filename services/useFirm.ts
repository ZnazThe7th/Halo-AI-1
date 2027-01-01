/** The shared firm the signed-in person belongs to. A copy stays on the device, so the clock knows the firm's rates offline. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MyFirm } from '../shared/firm';
import { firmApi } from './apiService';

const REFRESH_MS = 5 * 60_000;
const keyFor = (email: string) => `halo_firm_${email}`;

function kept(email: string): MyFirm | null {
  try { const f = JSON.parse(localStorage.getItem(keyFor(email)) ?? 'null'); return f?.id && Array.isArray(f.rates) && f.rates.length ? f : null; } catch { return null; }
}

/** `onEnded` is called when the firm was closed, or its owner removed this person. */
export function useFirm(email: string | null, onEnded: (name: string) => void) {
  const [firm, setFirm] = useState<MyFirm | null>(null);
  const current = useRef<MyFirm | null>(null);
  const ended = useRef(onEnded);
  ended.current = onEnded;

  const adopt = useCallback((next: MyFirm | null) => {
    if (!email) return;
    try { if (next) localStorage.setItem(keyFor(email), JSON.stringify(next)); else localStorage.removeItem(keyFor(email)); } catch { /* Storage is full or blocked: it is fetched again next time */ }
    if (JSON.stringify(next) === JSON.stringify(current.current)) return;
    current.current = next;
    setFirm(next);
  }, [email]);

  const refresh = useCallback(async () => {
    const before = current.current;
    const { data, error } = await firmApi.get();
    if (error || !data || current.current !== before) return; // Something newer happened meanwhile
    adopt(data.firm);
    if (before && !data.firm) ended.current(before.name);
  }, [adopt]);

  useEffect(() => {
    if (!email) return;
    current.current = kept(email);
    setFirm(current.current);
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
      setFirm(null);
    };
  }, [email, refresh]);

  return { firm, adopt, refresh };
}
