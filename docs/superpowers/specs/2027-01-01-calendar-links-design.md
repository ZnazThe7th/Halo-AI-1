# Calendar links

Step 3 of five. Approved on 2027-01-01: show Halo in the person's own calendar, and block customers from booking when that calendar is busy.

## Why

People plan their day in Google, Apple or Outlook. Halo appointments don't appear there, so they have to be typed twice. Customers can also book a time when the person is busy elsewhere, because Halo can't see it.

It fails if a customer learns what someone is busy with, if a Halo appointment that was moved or cancelled keeps blocking its old time, or if an unreachable calendar stops customers from booking at all.

## What it does

**Your calendar, in Settings**

*See Halo in your calendar*
- *Get my link* makes a private link, with short steps for Google (on a computer), Apple and Outlook. On an Apple device one tap opens Calendar.
- It holds the last 30 days and the next 12 months: time, client name and service, or the type of entry for meetings and blocked time. Pending appointments say so. Cancelled ones are left out.
- Never in it: phone numbers, emails, notes, prices, pay, tasks or team work.
- *Replace link* makes a new one and ends the old one. *Turn off* ends it.

*Block my busy times*
- Paste up to three private links, for example work and home. Google, Apple and Outlook.com or Microsoft 365 are accepted.
- Halo reads a link before accepting it, and shows what it found: "12 busy times in the next 14 days", with the next few times.
- Each link shows when it was last read, *Check now* and *Remove*.

**Booking page.** A time that overlaps something busy isn't offered. Customers see the same page as on a day that is full, and never why.

**Add to calendar**
- Customers get it after booking: service, business name, time and length.
- The person gets it in the menu of any appointment in Halo, for a calendar that doesn't use the link.

**Demo.** Shows an example link and an example busy time, and saves nothing.

## Rules

1. **Only times are kept.** Halo reads the calendar, keeps the start and end of busy times for the next 90 days, and throws the rest away. Titles, places and guests are never stored, logged or sent to a browser.
2. **Busy means what the calendar says.** Events marked Free and cancelled events don't block. An all-day event blocks the day only if it is marked Busy.
3. **Halo never blocks itself.** Events that came from Halo are recognised and skipped, so moving or cancelling an appointment frees its old time even if a copy is still in the other calendar.
4. **Read when it matters.** The links are read again when a customer looks at times, if the last reading is over 5 minutes old, and once more just before a booking is accepted, if it is over 1 minute old.
5. **A calendar that can't be read never closes the booking page.** Halo waits 4 seconds at most, keeps using the last times it read, and tells the person on Today and in Settings after 24 hours of failures.
6. **Nobody already booked is affected.** Busy times only hide times from new customers. The person can still add anything by hand.
7. **Repeats and time zones follow Halo's calendar.** A repeat with one cancelled visit shows every visit but that one. Clock changes don't move an appointment.
8. **Each person has their own links.** Being in a team shares none of this.

## How fast it is

| Direction | Who decides | What to expect |
|---|---|---|
| Halo to the other calendar, by link | The calendar | Microsoft says about every 3 hours, sometimes over 24. Google gives no figure, and people report 12 to 24 hours. |
| *Add to calendar* | Nobody | Straight away, once. It doesn't follow later changes. |
| The other calendar to Halo | Both | Halo reads it within minutes. How soon each company puts a new event in its private link is **not published, and must be measured** on a real calendar before this goes live. |

If Google's private link turns out to be hours behind, blocking is not reliable enough there. Then it stays off for Google and the choice comes back to the owner: accept the delay, or build approach 3.

**Result, January 1, 2027:** tried once with a real Google calendar. The owner saw a newly added event in Halo after *Check now*. The server log puts connecting the calendar and its last read about three minutes apart, so blocking stays available for Google. Apple and Outlook haven't been tried with a real calendar.

## Approaches

1. Show Halo in the calendar only. Least to build. Customers can still book over other commitments.
2. **Links in both directions (chosen).** Works with all three calendars, needs no review by Google or Microsoft, and can be turned off at any time.
3. Sign in with Google or Microsoft. Fastest, but Google must review Halo first, Halo would hold lasting access to people's calendars, and Apple isn't covered.

## Decided by the builder

- Two new empty tables, closed to everyone but the server: the person's Halo link, and the links they pasted with the busy times last read. Nothing existing changes. Daily copies and device copies never include them.
- Only addresses at Google, Apple and Microsoft are fetched, over a secure connection, including after a redirect, with limits on size and time. This stops a pasted address from being used to reach anything else.
- A maintained library (`ical.js`) reads calendars. Repeats and time zones in real calendars have too many odd cases to write by hand.
- The pasted links are stored as they are, because Halo has to open them. They are treated like passwords: never logged, and shown only as the company's name.
- A link that works shows the next 12 months as separate visits, so Halo's own rules decide what repeats, not each calendar's.

## Limits

- Live site and database stay untouched until the owner says so. The tables must exist before the new version runs.
- Google's private link has to be copied on a computer. Some work or school accounts hide it. Apple needs *Public Calendar* turned on, which lets anyone who has that link see that calendar. Halo says so where it asks for the link.
- An appointment added with *Add to calendar* to an Outlook calendar shared as "busy only" can't be told apart from other plans, because Outlook removes the details. Halo says to change it there too after moving or cancelling.
- Apple, Google and Outlook invitations the person declined don't block, when the calendar says so.
- Same rules as the other screens: no text under 12px, controls at least 44px, accessible, reduced motion, 390px wide.

## How we'll know it works

- Each rule has a test through the real API, using sample calendars in the form each company produces, with repeats, exceptions, time zones and a clock change.
- One test reads everything a customer is sent and finds nothing from the person's calendar.
- Before going live, on the preview: a real Google calendar is connected, an event is added, and the time until Halo blocks it is measured. The same for Apple and Outlook if an account is available.

## Not in this step

Changing Halo from another calendar, showing other calendars' events inside Halo, warning when adding an appointment by hand over a busy time, reminders, updating a customer's calendar after a change, and a shared team calendar.
