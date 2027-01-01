/** What a person's own browser knows about their calendar links. */
export interface CalendarSource {
  id: string;
  company: string;
  readAt: string;
  /** The last try didn't work. */
  failing: boolean;
  /** It hasn't worked for a day. */
  overdue: boolean;
  /** Busy times in the next 14 days, and the first few, in milliseconds. */
  count: number;
  next: [start: number, end: number][];
}
export interface CalendarLinks { link: string | null; sources: CalendarSource[] }
