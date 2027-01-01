/** Reading other companies' calendars: only when someone is busy, and nothing else. */
import { expect, test } from 'vitest';
import { calendarAddress, download, readBusy } from '../server/busy';
import { customerEvent, eventsFile, ownerEvent } from '../shared/calendar';
import { APPLE, APPLE_LINK, calendar, event, GOOGLE, GOOGLE_LINK, internet, OUTLOOK, OUTLOOK_LINK } from './support/calendars';
import { studio } from './support/halo';

const ZONE = 'America/New_York';
const range = (from: string, to: string) => ({ from: Date.parse(from), to: Date.parse(to), timezone: ZONE, email: 'owner@example.com' });
const WEEK = range('2027-01-04T05:00:00Z', '2027-01-11T05:00:00Z');
const times = (text: string, options = WEEK) => readBusy(text, options).map(([a, b]) => `${new Date(a).toISOString().slice(0, 16)} ${new Date(b).toISOString().slice(0, 16)}`);
const one = (...lines: string[]) => times(calendar(event('UID:x', ...lines)));

test('Google: busy events count, and free, cancelled and declined ones do not', () => {
  expect(times(GOOGLE)).toEqual(['2027-01-05T15:00 2027-01-05T16:00', '2027-01-07T05:00 2027-01-08T05:00', '2027-01-08T17:00 2027-01-08T18:00']);
});

test('Outlook: its own time zone names and busy marks are understood', () => {
  expect(times(OUTLOOK)).toEqual(['2027-01-05T14:30 2027-01-05T15:30', '2027-01-07T05:00 2027-01-09T05:00']);
});

test('Apple: a weekly class keeps its time across a clock change, with one week moved and one taken out', () => {
  expect(times(APPLE, range('2027-02-20T00:00:00Z', '2027-05-01T00:00:00Z'))).toEqual([
    '2027-03-01T15:00 2027-03-01T16:30', '2027-03-15T14:00 2027-03-15T15:30', '2027-03-23T18:00 2027-03-23T19:00', '2027-03-29T14:00 2027-03-29T15:30',
  ]);
});

test('only times come out', () => {
  expect(JSON.stringify(readBusy(GOOGLE, WEEK))).toMatch(/^[\d,[\]]+$/);
});

test('an all-day event counts only if it is marked busy', () => {
  expect(one('DTSTART;VALUE=DATE:20270106', 'SUMMARY:Unmarked')).toEqual([]);
  expect(one('DTSTART;VALUE=DATE:20270106', 'TRANSP:OPAQUE')).toEqual(['2027-01-06T05:00 2027-01-07T05:00']);
});

test('a time without a zone is in the business’s own', () => {
  expect(one('DTSTART:20270106T090000', 'DTEND:20270106T100000')).toEqual(['2027-01-06T14:00 2027-01-06T15:00']);
  expect(one('DTSTART;TZID=Europe/Paris:20270106T090000', 'DTEND;TZID=Europe/Paris:20270106T100000')).toEqual(['2027-01-06T08:00 2027-01-06T09:00']); // Named, but not described
});

test('busy times that touch or overlap become one, and ones outside the range are left out', () => {
  const at = (from: string, to: string) => event(`UID:${from}`, `DTSTART:${from}`, `DTEND:${to}`);
  expect(times(calendar(at('20270106T100000Z', '20270106T120000Z'), at('20270106T110000Z', '20270106T113000Z'), at('20270106T120000Z', '20270106T130000Z'), at('20270104T040000Z', '20270104T060000Z'), at('20260104T040000Z', '20260104T060000Z'), at('20280104T040000Z', '20280104T060000Z'))))
    .toEqual(['2027-01-04T04:00 2027-01-04T06:00', '2027-01-06T10:00 2027-01-06T13:00']);
});

test('a repeat that began years ago is still found', () => {
  expect(one('DTSTART:20150105T150000Z', 'DTEND:20150105T153000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE')).toEqual(['2027-01-04T15:00 2027-01-04T15:30', '2027-01-06T15:00 2027-01-06T15:30']);
  expect(one('DTSTART:20150105T150000Z', 'DTEND:20150105T153000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20160105T150000Z')).toEqual([]);
});

test('a moved visit counts once, even when its original day is outside the range', () => {
  const master = event('UID:m', 'DTSTART:20270104T150000Z', 'DTEND:20270104T160000Z', 'RRULE:FREQ=WEEKLY');
  const moved = event('UID:m', 'RECURRENCE-ID:20270201T150000Z', 'DTSTART:20270107T150000Z', 'DTEND:20270107T160000Z');
  const gone = event('UID:m', 'RECURRENCE-ID:20270104T150000Z', 'DTSTART:20270104T150000Z', 'DTEND:20270104T160000Z', 'STATUS:CANCELLED');
  expect(times(calendar(master, moved, gone))).toEqual(['2027-01-07T15:00 2027-01-07T16:00']);
});

test("Halo's own appointments never block, but a visit booked with another business does", () => {
  const own = ownerEvent({ id: 'a', clientName: 'Jane', serviceId: 'piano', date: '2027-01-05', time: '10:00', status: 'CONFIRMED' } as never, studio() as never, ZONE);
  const visit = customerEvent({ id: 'b', service: 'Haircut', business: 'Salon', date: '2027-01-06', time: '10:00', durationMin: 60, timezone: ZONE });
  expect(times(eventsFile([own, visit], new Date()))).toEqual(['2027-01-06T15:00 2027-01-06T16:00']);
  // Google gives an event added from a link its own ID, and keeps the note
  expect(one('DTSTART:20270106T150000Z', 'DTEND:20270106T160000Z', `DESCRIPTION:${own.note}`)).toEqual([]);
});

test('one broken event does not hide the others, and a broken calendar is refused', () => {
  expect(times(calendar(event('UID:bad', 'DTSTART:banana'), event('UID:none'), event('UID:ok', 'DTSTART:20270106T150000Z', 'DTEND:20270106T160000Z')))).toEqual(['2027-01-06T15:00 2027-01-06T16:00']);
  for (const text of ['', '<html>Sign in</html>', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n']) expect(() => readBusy(text, WEEK)).toThrow();
});

test('rules without an end, or that never happen, do not hang', () => {
  const started = performance.now();
  for (const rule of ['FREQ=SECONDLY', 'FREQ=MINUTELY', 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30', 'FREQ=DAILY;INTERVAL=0', 'FREQ=MONTHLY;BYMONTHDAY=31;BYMONTH=2', 'FREQ=DAILY;BYHOUR=99']) {
    try { one('DTSTART:19700101T000000Z', 'DTEND:19700101T000100Z', `RRULE:${rule}`); } catch { /* Refused is fine. Waiting is not */ }
  }
  expect(performance.now() - started).toBeLessThan(3000);
});

test('a calendar with twenty years in it is read in about a second', () => {
  const day = (i: number) => new Date(Date.parse('2007-01-01') + i * 8.64e6 * 5).toISOString().slice(0, 19).replace(/[-:]/g, '');
  const big = calendar(...Array.from({ length: 15_000 }, (_, i) => event(`UID:${i}`, `DTSTART:${day(i)}Z`, 'DURATION:PT1H', `DESCRIPTION:${'x'.repeat(200)}`)));
  const started = performance.now();
  expect(times(big, range('2027-01-04T05:00:00Z', '2027-04-11T05:00:00Z')).length).toBeGreaterThan(1);
  expect(performance.now() - started).toBeLessThan(1500);
});

test('hundreds of old repeats are read in about a second', () => {
  const many = Array.from({ length: 400 }, (_, i) => event(`UID:${i}`, `DTSTART;TZID=America/New_York:2010010${1 + (i % 9)}T${String(8 + (i % 10)).padStart(2, '0')}0000`, 'DURATION:PT30M', `RRULE:FREQ=${['DAILY', 'WEEKLY', 'MONTHLY', 'WEEKLY;BYDAY=MO,TU,WE,TH,FR'][i % 4]}`));
  const started = performance.now();
  expect(times(calendar(...many), range('2027-01-04T05:00:00Z', '2027-04-06T05:00:00Z')).length).toBeGreaterThan(90);
  expect(performance.now() - started).toBeLessThan(2500);
});

// ---- The address ----

test('links from the three companies are accepted, however they are copied', () => {
  expect(calendarAddress(` ${GOOGLE_LINK}\n`)).toEqual({ url: GOOGLE_LINK, company: 'Google' });
  expect(calendarAddress(OUTLOOK_LINK)).toEqual({ url: OUTLOOK_LINK, company: 'Outlook' });
  expect(calendarAddress('https://outlook.live.com/owa/calendar/a/b/cid-C/calendar.ics')).toMatchObject({ company: 'Outlook' });
  expect(calendarAddress(APPLE_LINK)).toEqual({ url: APPLE_LINK.replace('webcal', 'https'), company: 'Apple' });
});

test('anything else is refused with what to do instead', () => {
  expect(calendarAddress(OUTLOOK_LINK.replace('.ics', '.html'))).toEqual({ error: expect.stringMatching(/ICS/) });
  expect(calendarAddress('https://calendar.google.com/calendar/embed?src=me%40example.com')).toEqual({ error: expect.stringMatching(/Secret address/) });
  expect(calendarAddress('https://halo-assistant.app/api/calendar/feed/abc.ics')).toEqual({ error: expect.stringMatching(/Halo/) });
  for (const bad of ['', 'hello', 'http://169.254.169.254/latest', 'https://localhost/x.ics', 'https://evilicloud.com/published/2/x', 'https://calendar.google.com.evil.com/calendar/ical/a/basic.ics',
    'https://calendar.google.com@evil.com/calendar/ical/a/basic.ics', 'https://user:pass@calendar.google.com/calendar/ical/a/basic.ics', 'https://calendar.google.com:8443/calendar/ical/a/basic.ics', 'file:///etc/passwd', null, 5, `${GOOGLE_LINK}${'a'.repeat(3000)}`]) {
    expect(calendarAddress(bad), String(bad).slice(0, 80)).toEqual({ error: expect.any(String) });
  }
});

const sent = (to: string, status = 302) => () => new Response(null, { status, headers: { location: to } });

test('a redirect is followed only to the same companies', async () => {
  const web = internet({ [GOOGLE_LINK]: sent(OUTLOOK_LINK), [OUTLOOK_LINK]: GOOGLE });
  expect(await download(GOOGLE_LINK, web.fetch)).toBe(GOOGLE);
  for (const to of ['http://169.254.169.254/', 'https://evil.example/x.ics', 'http://calendar.google.com/calendar/ical/a/basic.ics', 'file:///etc/passwd', '']) {
    const trap = internet({ [GOOGLE_LINK]: sent(to) });
    await expect(download(GOOGLE_LINK, trap.fetch)).rejects.toThrow();
    expect(trap.asked).toEqual([GOOGLE_LINK]);
  }
  const loop = internet({ [GOOGLE_LINK]: sent(GOOGLE_LINK) });
  await expect(download(GOOGLE_LINK, loop.fetch)).rejects.toThrow();
  expect(loop.asked.length).toBeLessThan(6);
});

test('a calendar that is missing, endless or silent is given up on', async () => {
  await expect(download(GOOGLE_LINK, internet({}).fetch)).rejects.toThrow();
  const chunk = new Uint8Array(1_000_000).fill(65);
  let sentBytes = 0;
  const endless = internet({ [GOOGLE_LINK]: () => new Response(new ReadableStream({ pull(c) { sentBytes += chunk.length; c.enqueue(chunk); } })) });
  await expect(download(GOOGLE_LINK, endless.fetch)).rejects.toThrow();
  expect(sentBytes).toBeLessThan(20_000_000);
  const started = performance.now();
  await expect(download(GOOGLE_LINK, internet({ [GOOGLE_LINK]: () => new Promise(() => {}) }).fetch, 200)).rejects.toThrow();
  await expect(download(GOOGLE_LINK, internet({ [GOOGLE_LINK]: () => new Response(new ReadableStream({})) }).fetch, 200)).rejects.toThrow(); // Starts, then stalls
  expect(performance.now() - started).toBeLessThan(2000);
});

test('the link is never in an error', async () => {
  for (const page of [undefined, () => { throw new Error(`fetch failed for ${GOOGLE_LINK}`); }, sent('https://evil.example/?private-0123456789abcdef')]) {
    const e = await download(GOOGLE_LINK, internet(page ? { [GOOGLE_LINK]: page as never } : {}).fetch).catch((x) => x);
    expect(`${e.message} ${e.stack} ${JSON.stringify(e)} ${e.cause ?? ''}`).not.toMatch(/0123456789abcdef/);
  }
});

test('the last visit of a repeat counts east of London too', () => {
  const class_ = ['DTSTART;TZID=Asia/Tokyo:20270104T100000', 'DTEND;TZID=Asia/Tokyo:20270104T110000'];
  expect(one(...class_, 'RRULE:FREQ=DAILY;UNTIL=20270106T010000Z')).toEqual(['2027-01-05T01:00 2027-01-05T02:00', '2027-01-06T01:00 2027-01-06T02:00']);
});
