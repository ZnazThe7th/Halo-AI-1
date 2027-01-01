/** The signed-in person's calendar links, or the demo's. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CalendarLinks } from '../shared/calendarLinks';
import { calendarApi, type ApiResponse, type CalendarApi } from './apiService';
import { demoCalendar } from './demoCalendar';

export interface OwnCalendars {
  /** Null while loading, or when they can't be loaded. */
  links: CalendarLinks | null;
  failed: boolean;
  api: CalendarApi;
  /** Runs a change and shows how things are afterwards. Resolves to what went wrong, if anything. */
  run: (change: Promise<ApiResponse<CalendarLinks>>) => Promise<string | undefined>;
}

export function useCalendarLinks(email: string | null, demo: boolean): OwnCalendars | null {
  const who = demo ? 'demo' : email;
  const api = useMemo(() => (demo ? demoCalendar() : calendarApi), [demo]);
  const [state, setState] = useState<{ who: string | null; links: CalendarLinks | null; failed: boolean }>({ who: null, links: null, failed: false });

  const run = useCallback(async (change: Promise<ApiResponse<CalendarLinks>>) => {
    const { data, error } = await change;
    if (error || !data) { setState((s) => (s.who === who ? { ...s, failed: !s.links } : { who, links: null, failed: true })); return error ?? 'Something went wrong. Please try again.'; }
    setState({ who, links: data, failed: false });
  }, [who]);

  useEffect(() => {
    if (!who) return;
    const refresh = () => void run(api.get());
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [who, api, run]);

  if (!who) return null;
  return { api, run, links: state.who === who ? state.links : null, failed: state.who === who && state.failed };
}
