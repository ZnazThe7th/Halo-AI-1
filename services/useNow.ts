import { useEffect, useState } from 'react';

/** The current time, kept fresh so "in 40 minutes" stays true while the screen is open. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = setInterval(update, 20_000);
    document.addEventListener('visibilitychange', update); // Phones pause timers in the background
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);
  return now;
}

export const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
