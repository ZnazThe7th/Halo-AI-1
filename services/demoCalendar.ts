/** Example calendar links for people trying Halo without an account. Nothing is saved or sent. */
import { toLocalDateStr } from '../constants';
import { zonedToUtc } from '../shared/calendar';
import type { CalendarLinks } from '../shared/calendarLinks';
import { addDays } from '../shared/scheduling';
import type { ApiResponse, CalendarApi } from './apiService';

const LINK = '/api/calendar/feed/this-is-an-example.ics';

export function demoCalendar(): CalendarApi {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const lunch = (days: number): [number, number] => { const day = addDays(toLocalDateStr(), days); return [zonedToUtc(day, 12 * 60, zone), zonedToUtc(day, 13 * 60 + 30, zone)]; };
  let now: CalendarLinks = {
    link: null,
    sources: [{ id: 'demo', company: 'Google', readAt: new Date().toISOString(), failing: false, overdue: false, count: 2, next: [lunch(1), lunch(3)] }],
  };
  const set = async (change: Partial<CalendarLinks>): Promise<ApiResponse<CalendarLinks>> => { now = { ...now, ...change }; return { status: 200, data: now }; };
  return {
    get: () => set({}),
    makeLink: () => set({ link: LINK }),
    endLink: () => set({ link: null }),
    check: () => set({ sources: now.sources.map((s) => ({ ...s, readAt: new Date().toISOString() })) }),
    disconnect: (id) => set({ sources: now.sources.filter((s) => s.id !== id) }),
    connect: async () => ({ status: 400, error: 'This is the demo. Sign in to connect your own calendar.' }),
  };
}
