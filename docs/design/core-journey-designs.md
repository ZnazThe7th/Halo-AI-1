# Core journey: critique and proposed designs

Status: **approved and built**, in an Apple-like style at the owner's request (large clear type, more space, rounded shapes, quiet motion). The approved layouts and the black and orange are unchanged.

What differs from the drawings:

- Shapes are rounder, and related rows sit in one rounded group instead of between lines.
- Apple devices use their own system font. Everything else uses Inter.
- Adding and editing use one form on both Today and Calendar. "Blocked" is a type of entry, not a status of a visit.
- The rating question writes the service in lower case ("How was your piano lesson?") and keeps initials such as "PT".
- Movement is short and only marks a change. With reduced motion switched on, things fade instead of sliding.

Boards: [Figma, before and after](https://www.figma.com/design/KjMUfbkkL1KzHs2gchqBer?node-id=2-2)

*Reviewed in one pass instead of two independent reviews, because no second reviewer was requested for this work.*

Screens were captured from the real app with sample data at a fixed time (Tuesday 5 January 2027, 10:20), on a 390×844 phone and a 1280×860 computer.

## What is wrong today

Usability score: **21 out of 40** (Nielsen's ten heuristics, 0 to 4 each). The score is a judgement; the measurements below are not.

| Heuristic | Score | Main reason |
| --- | --- | --- |
| Shows what is going on | 2 | Nothing marks the current or next appointment |
| Speaks the user's language | 2 | "Today's load", "Gross revenue", "System time", "Cal", "Biz" |
| Control and freedom | 3 | Back works; Cancel sits next to Complete on every row |
| Consistency | 2 | Three styles for the same status; rating page looks like another product |
| Prevents mistakes | 2 | You cannot see which days are open before choosing one |
| Recognise, don't remember | 1 | Phone calendar entries are cut to "14…" |
| Efficient to use | 2 | The day's list starts about 860px down the phone screen |
| Focused design | 1 | Slogan, clock and four boxes come before the work |
| Helps recover from errors | 3 | Errors say what to do |
| Help | 3 | Tutorial is available |

| Measured on a phone | Booking | Today | Calendar | Rating |
| --- | --- | --- | --- | --- |
| Serious accessibility errors (elements) | 5 / 2 / 5 by step | 30 | 15 | 0 |
| Text under 12px | 0 | 22 | 100 | 0 |
| Controls under 44px | Back link | 22 of 30 | 8 of 15 | 0 |

## What changes

**Booking.** Services are one clean list. The next two weeks are visible at once, with full and past days greyed out. Times are grouped by morning and afternoon. The chosen time and the button stay at the bottom of the screen. The confirmation leads with the date and time.

**Today.** The day comes first, as one timeline with a line for the current time. The next visit is larger. The orange Complete button sits on the visit that has already finished. The gap suggestion sits inside the gap. Earnings, upcoming visits and the seven-day chart follow.

**Calendar.** On a phone, dots mark busy days and the chosen day's appointments are listed below in full. On a computer, the same list sits beside the month.

**Rating.** One question, large stars, and words for the chosen score.

**Look.** Black, orange and Inter stay. Capital letters, monospace numbers, nested boxes and glow go. The Halo ring from the logo marks each visit: open for to come, orange with its dot for next, filled for done. The light theme is covered on the owner's screens.

## Existing controls that move or change

- **Cancel** moves into each appointment's ⋮ menu, beside Edit and Remove.
- **Complete** shows on finished visits and the next one. For later visits it is in the ⋮ menu.
- **Time zone picker** in the calendar is removed. It changes a label but never converts a time.
- The slogan and clock are removed from Today.
- Tapping a day in the calendar selects it. **Add** creates an appointment for that day.
- Phone labels "Home", "Cal" and "Biz" become "Today", "Calendar" and "Business". On a computer, "Dashboard" becomes "Today" and "Order page" becomes "Booking page".
- Coloured status badges become words, shown only when something needs attention ("Not confirmed yet").

## Where the ideas come from

| Reference | What we take |
| --- | --- |
| [Fresha booking](https://mobbin.com/flows/7121fd1b-35ef-48da-87d5-aacbd1ba81a8) | Days in view, sticky Continue, confirmation led by date and time |
| [Fresha services](https://mobbin.com/flows/98f220ae-7b2b-40d3-b298-88c73f8d32a6) | Service rows with length and price, full days marked |
| [IKEA](https://mobbin.com/flows/64df5892-fc18-4edb-ba02-8b365b63bebe) | Says which time zone the times are in |
| [Headspace](https://mobbin.com/flows/b0f34094-82f3-4e99-a7dd-76ce3cfedd38) | Morning and afternoon groups |
| [Zocdoc](https://mobbin.com/flows/fcd6461e-af19-4ca9-9864-8b21c286888c) | Compact times, review before booking |
| [Crate & Barrel](https://mobbin.com/flows/040b5c10-f536-46eb-99dd-6d1c354b13aa) | Appointment details kept in view |
| [Jobber](https://mobbin.com/flows/6ed94ba5-43e2-40c7-b8f9-95e98aebc641) | Owner's day as a list, done visits quieter |
| [Rover](https://mobbin.com/flows/03d64a2d-c116-4a48-b91a-bf3bdcbdf74f) | Month for busy days, tap a day for details |
| [Amie](https://mobbin.com/screens/5330247b-2fcd-497e-9dfe-8355835bfb14), [Todoist](https://mobbin.com/screens/d47e73a3-2711-4811-b66f-616f1c905bf3) | Line for the current time |
| [Chipotle](https://mobbin.com/screens/18b1f556-427f-4168-af69-17556ac8ecac), [Depop](https://mobbin.com/screens/d347ab21-15d7-4ee4-9321-d72c46cb49b8) | Words for the chosen stars |
| Taste Engine, service booking flow | Two-week day strip, time zone note, honest note under the button |
| Taste Engine, day planner | Current item emphasised, finished items faded |

## Measured on the built screens

Same sample data, time and screen sizes as before.

| | Before | After |
| --- | --- | --- |
| Accessibility errors, Today on a phone (elements) | 30 | 0 |
| Accessibility errors, Calendar on a phone | 15 | 0 |
| Accessibility errors, booking on a phone, by step | 5 / 2 / 5 | 0 / 0 / 0 |
| Text under 12px, Today / Calendar on a phone | 22 / 100 | 0 / 0 |
| Controls under 44px, Today / Calendar on a phone | 22 of 30 / 8 of 15 | 0 / 0 |
| First appointment on a phone starts at | about 860px | about 170px |
| Impeccable detector findings, booking / rating / app home | 1 / 1 / 10 | 0 / 0 / 0 |

Lighthouse, simulated mid-range phone, one run each against the built files on a local server with compression: booking 99, rating 99, Today (signed out) 100 for performance, and 100 for accessibility on all three.

Not covered: Clients, My Business, Save Points, Settings and the AI chat were outside this work and still have small text and low contrast. Nothing was tested on a physical phone or in Safari.

`tests/screens.test.ts` keeps these rules in place for booking, rating, Today and Calendar, on a phone and a computer, in dark and light.
