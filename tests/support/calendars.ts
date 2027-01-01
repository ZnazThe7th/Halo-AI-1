/** Calendars in the form each company writes them, and a stand-in for the internet that serves them. */
const wrap = (lines: string[], name = '') => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'CALSCALE:GREGORIAN', ...(name ? [`X-WR-CALNAME:${name}`] : []), ...lines, 'END:VCALENDAR', ''].join('\r\n');
export const event = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
export const calendar = (...events: string[][]) => wrap(events.flat());

const NEW_YORK = (tzid: string) => ['BEGIN:VTIMEZONE', `TZID:${tzid}`,
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD', 'END:VTIMEZONE'];

/** January 2027 is winter in New York, five hours behind. */
export const GOOGLE = wrap([
  'X-WR-TIMEZONE:America/New_York', ...NEW_YORK('America/New_York'),
  ...event('DTSTART;TZID=America/New_York:20270105T100000', 'DTEND;TZID=America/New_York:20270105T110000', 'UID:one@google.com', 'STATUS:CONFIRMED', 'SUMMARY:Dentist, Dr. Secret', 'LOCATION:12 Hidden St', 'DESCRIPTION:Root canal', 'TRANSP:OPAQUE'),
  ...event('DTSTART:20270105T180000Z', 'DTEND:20270105T190000Z', 'UID:free@google.com', 'STATUS:CONFIRMED', 'SUMMARY:Maybe lunch', 'TRANSP:TRANSPARENT'),
  ...event('DTSTART:20270105T200000Z', 'DTEND:20270105T210000Z', 'UID:off@google.com', 'STATUS:CANCELLED', 'SUMMARY:Called off', 'TRANSP:OPAQUE'),
  ...event('DTSTART;VALUE=DATE:20270106', 'DTEND;VALUE=DATE:20270107', 'UID:birthday@google.com', 'SUMMARY:Birthday', 'TRANSP:TRANSPARENT'),
  ...event('DTSTART;VALUE=DATE:20270107', 'DTEND;VALUE=DATE:20270108', 'UID:holiday@google.com', 'SUMMARY:Away', 'TRANSP:OPAQUE'),
  ...event('DTSTART:20270108T150000Z', 'DTEND:20270108T160000Z', 'UID:no@google.com', 'SUMMARY:Not going', 'TRANSP:OPAQUE', 'ATTENDEE;CUTYPE=INDIVIDUAL;PARTSTAT=DECLINED;CN=me:mailto:me@example.com', 'ATTENDEE;PARTSTAT=ACCEPTED:mailto:them@example.com'),
  ...event('DTSTART:20270108T170000Z', 'DTEND:20270108T180000Z', 'UID:yes@google.com', 'SUMMARY:They are not going', 'TRANSP:OPAQUE', 'ATTENDEE;PARTSTAT=ACCEPTED:mailto:me@example.com', 'ATTENDEE;PARTSTAT=DECLINED:mailto:them@example.com'),
], 'me@example.com');

/** Shared as "Can view when I'm busy". Outlook uses its own names for time zones. */
export const OUTLOOK = wrap([
  'METHOD:PUBLISH', ...NEW_YORK('Eastern Standard Time'),
  ...event('UID:040000008200E00074C5B7101A82E0080', 'SUMMARY:Busy', 'DTSTART;TZID=Eastern Standard Time:20270105T093000', 'DTEND;TZID=Eastern Standard Time:20270105T103000', 'CLASS:PUBLIC', 'TRANSP:OPAQUE', 'STATUS:CONFIRMED', 'X-MICROSOFT-CDO-BUSYSTATUS:BUSY'),
  ...event('UID:0400000082', 'SUMMARY:Free', 'DTSTART;TZID=Eastern Standard Time:20270105T120000', 'DTEND;TZID=Eastern Standard Time:20270105T123000', 'X-MICROSOFT-CDO-BUSYSTATUS:FREE'),
  ...event('UID:0400000083', 'SUMMARY:Away', 'DTSTART;VALUE=DATE:20270107', 'DTEND;VALUE=DATE:20270109', 'X-MICROSOFT-CDO-BUSYSTATUS:OOF'),
]);

/** A weekly meeting across the March clock change, with one week moved and one taken out. */
export const APPLE = wrap([
  'PRODID:-//Apple Inc.//macOS 15//EN', ...NEW_YORK('America/New_York'),
  ...event('DTSTART;TZID=America/New_York:20270301T100000', 'DURATION:PT1H30M', 'RRULE:FREQ=WEEKLY;COUNT=5', 'EXDATE;TZID=America/New_York:20270308T100000', 'UID:weekly', 'SUMMARY:Class', 'SEQUENCE:0'),
  ...event('DTSTART;TZID=America/New_York:20270323T140000', 'DURATION:PT1H', 'RECURRENCE-ID;TZID=America/New_York:20270322T100000', 'UID:weekly', 'SUMMARY:Class, moved', 'SEQUENCE:1'),
]);

export const GOOGLE_LINK = 'https://calendar.google.com/calendar/ical/me%40example.com/private-0123456789abcdef/basic.ics';
export const OUTLOOK_LINK = 'https://outlook.office365.com/owa/calendar/abc@example.com/def/calendar.ics';
export const APPLE_LINK = 'webcal://p55-caldav.icloud.com/published/2/MTIzNDU2';

/** Serves `pages` in place of the internet. A page is its text, or what to do when it is asked for. */
export function internet(pages: Record<string, string | (() => Response | Promise<Response>)>) {
  const asked: string[] = [];
  const fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push(url);
    const page = pages[url];
    if (page === undefined) return new Response('Not found', { status: 404 });
    if (typeof page === 'string') return new Response(page, { headers: { 'content-type': 'text/calendar' } });
    return await new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      Promise.resolve(page()).then(resolve, reject);
    });
  }) as typeof globalThis.fetch;
  return { pages, asked, fetch };
}
