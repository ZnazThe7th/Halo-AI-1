/** The signed-in person's own look: kept on this device for a quick start, and on their sign-in for their other devices. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cssVariables, isLook, paletteFor, type Look } from '../shared/look';
import { getLook, saveLook } from './apiService';

const SAVE_AFTER_MS = 400; // Dragging across the color picker changes the look many times a second
const keyFor = (email: string) => `halo_look_${email}`;

interface Kept { look: Look; unsaved?: boolean }
function kept(email: string): Kept | null {
  try { const k = JSON.parse(localStorage.getItem(keyFor(email)) ?? 'null'); return isLook(k?.look) ? k : null; } catch { return null; }
}
function keep(email: string, value: Kept) {
  try { localStorage.setItem(keyFor(email), JSON.stringify(value)); } catch { /* Storage is full or blocked: the account still has it */ }
}

export function useLook(email: string | null) {
  const [look, setLook] = useState<Look | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Sends a look that has not reached the account yet. */
  const send = useCallback(async (address: string) => {
    clearTimeout(timer.current);
    const waiting = kept(address);
    if (!waiting?.unsaved) return;
    const { error } = await saveLook(waiting.look);
    const now = kept(address);
    if (!now || JSON.stringify(now.look) !== JSON.stringify(waiting.look)) return; // Changed again, or signed out, meanwhile
    if (!error) keep(address, { look: waiting.look });
    setSaveFailed(!!error);
  }, []);

  useEffect(() => {
    if (!email) return;
    let current = true;
    setLook(kept(email)?.look ?? null);
    const refresh = async () => {
      if (kept(email)?.unsaved) return send(email);
      const { data } = await getLook();
      if (!current || !data || kept(email)?.unsaved) return;
      if (isLook(data.look)) { keep(email, { look: data.look }); setLook(data.look); }
    };
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => {
      current = false;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
      clearTimeout(timer.current);
      setLook(null);
      setSaveFailed(false);
    };
  }, [email, send]);

  const change = useCallback((next: Look) => {
    setLook(next);
    if (!email) return; // The demo: nothing to save it to
    keep(email, { look: next, unsaved: true });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send(email), SAVE_AFTER_MS);
  }, [email, send]);

  /** Before signing out: saves what is waiting, then clears this device. */
  const forget = useCallback(async () => {
    if (email) { await send(email); localStorage.removeItem(keyFor(email)); }
    setLook(null);
  }, [email, send]);

  return { look, change, forget, saveFailed };
}

/** Colors the whole page. */
export function useApplyLook(look: Look) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const { dark, page } = paletteFor(look);
    const variables = cssVariables(look);
    root.classList.toggle('dark', dark);
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page);
    return () => { for (const name of Object.keys(variables)) root.style.removeProperty(name); };
  }, [look]);
}
