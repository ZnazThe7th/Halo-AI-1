# Calendar links: build plan

> Built inline, one task at a time, with a failing test before each part.

**Goal:** Halo appointments show in the person's own calendar, and busy times there can't be booked by customers.

**Spec:** `docs/superpowers/specs/2027-01-01-calendar-links-design.md` (rule numbers below refer to it)

**Approach:** one shared file turns appointments into calendar events, for the private link, for single events and for the demo. On the server, one file reads other companies' calendars into plain start and end times, and another holds the links and decides when to read again. The booking rules take those times as one more reason a slot is taken.

**Constraints:** no change to existing tables. The live database and site stay as they are until the owner says so. Only Google, Apple and Microsoft addresses are ever fetched. 12px text, 44px controls, 390px wide, reduced motion, accessible.

- [ ] **1. Events out** `shared/calendar.ts`, `tests/calendar.test.ts`
  - `zonedToUtc(date, minutes, zone): number`, `ownerEvent(appt, business, zone)`, `customerEvent(...)`, `feedEvents(account, now)`: 30 days back, 365 ahead, each repeat on its own day.
  - `eventsFile(events, now, name?): string` (RFC 5545: escaped, folded at 75 bytes, CRLF), `googleLink(event): string`.
- [ ] **2. Busy times in** `server/busy.ts`, `tests/busy.test.ts`, dependency `ical.js`
  - `calendarAddress(pasted): { url, company }` or a message in words, `download(url, fetch)`: same companies after every redirect, 4 seconds, 15 MB.
  - `readBusy(text, { from, to, timezone, email }): [start, end][]`, merged, times only.
- [ ] **3. Booking** `shared/scheduling.ts`, `shared/booking.ts`, `tests/scheduling.test.ts`: `busy` in `availableSlots`, `openDays` and `addBooking`.
- [ ] **4. Server** `backend/migrations/004_calendar_links.sql`, `server/calendar.ts`, `server/public.ts`, `tests/calendar-api.test.ts`
  - `GET /api/calendar`, `POST` and `DELETE /api/calendar/link`, `GET /api/calendar/feed/:token.ics`, `POST /api/calendar/sources`, `POST /api/calendar/sources/:id/check`, `DELETE /api/calendar/sources/:id`, `GET /api/calendar/visits/:id/:date`, `GET /api/public/book/:slug/visits/:id`
- [ ] **5. Screens** `services/useCalendarLinks.ts`, `components/CalendarLinks.tsx`, `components/AddToCalendar.tsx`, `BookingForm`, `visits`, `Dashboard`, `App`, `tests/calendar-screen.test.ts`, `tests/screens.test.ts`
- [ ] **6. Check** full tests, types, build, screenshots, commit, push. Then ask before the live database change.

## Review focus

- A calendar with a rule that repeats forever, every second, or never: reading ends, and booking stays open.
- A pasted address that redirects somewhere private: it is never fetched.
- A Halo customer who also runs Halo: a visit they booked elsewhere still blocks their own time.
- A weekly meeting with one moved and one cancelled week, across a clock change: each week blocks the right time.
- Someone reads everything a customer is sent, and the server's log: nothing from the person's calendar.
