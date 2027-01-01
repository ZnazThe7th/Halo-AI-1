import { useEffect, useState } from 'react';

/** The current time, kept fresh so "in 40 minutes" stays true while the screen is open. */
export function useNow(everyMs = 20_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = setInterval(update, everyMs);
    document.addEventListener('visibilitychange', update); // Phones pause timers in the background
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, [everyMs]);
  return now;
}

export const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
