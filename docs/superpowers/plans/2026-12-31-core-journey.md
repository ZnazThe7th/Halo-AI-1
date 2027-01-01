# Halo core journey: design and plan

**Goal:** a customer books, the owner sees it and completes it, the customer rates it, and the revenue is correct.

**Approved scope (31 Dec 2026):** go deep on this journey only. No new features. Save Points, Settings and the AI chat are not restyled. No change to the live database or production without asking. Keep the black and orange identity. A failing test comes before each fix. **Stop for approval of the designs before building them.**

## Decisions

| Decision | Why | Rejected |
|---|---|---|
| Sessions are random tokens; only their hash is stored, in the database | Can't be forged, can be revoked, needs no extra secret | Signed cookies: can't be revoked after a password reset |
| Every save carries a `revision`; a stale save gets a 409 and the browser merges by record id | The owner's autosave would otherwise wipe a customer's booking | A separate bookings table: two sources of truth |
| Booking is compare-and-swap on `revision`, with retry | Two customers can't take one slot, and the calendar rules stay in one TypeScript module | Duplicating recurrence rules in SQL |
| Tables are closed to everyone except the server's service key | Current rules let anyone holding the anon key read everything | Keeping "allow all" policies |
| One API for local and live (`server/`) | The two copies have already drifted apart | Maintaining both |

## Modules

- `shared/scheduling.ts`: recurrence, what is on a date, durations, free slots
- `shared/money.ts`: price, revenue, tax and net for every screen
- `shared/merge.ts`: three-way merge by id
- `services/sync.ts`: load, save, retry and merge; never saves before a successful load
- `server/`: `app` (routes), `db`, `auth`, `public` (booking and rating), `ai`, `email`
- `backend/migrations/001_core_journey.sql`: run by the owner, never by us

## Tasks

- [x] 1. Test harness: Vitest, with real SQL in PGlite behind the real Supabase client
- [x] 2. Login: forged cookie rejected, logout and reset revoke sessions, Google token must be issued to Halo, attempts limited
- [x] 3. Save and load: stale save gets 409, a failed load never saves, offline edits survive a reload
- [x] 4. Secrets: AI calls go through the server; the build is scanned for keys
- [x] 5. Password reset that changes the password
- [x] 6. Deployment: valid `vercel.json`, customer links resolve
- [x] 7. Money and recurrence: one module used by every screen
- [x] 8. Booking: real link, real availability, one winner per slot
- [x] 9. Rating: unguessable single-use link that works on the customer's own device
- [x] 10. Browser test of the whole journey with separate owner and customer browsers
- [x] 11. Critique, reference study and before/after designs. **STOP for approval**
- [x] 12. Build the approved designs, then motion
- [x] 13. Final proof against every check, including failures. Still open: the owner trying it on a real phone, which needs the live setup steps first

## Review focus

1. An owner's tab left open while a customer books: the booking must survive.
2. Two customers submitting the same slot together: exactly one succeeds.
3. "Today" for the business differs from the customer's or server's time zone.
4. A weekly appointment or blocked time that falls on the requested day.
5. Email isn't configured: say so and offer the link; never claim it was sent.
