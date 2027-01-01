# Shared firm: build plan

> Built inline, one task at a time, with a failing test before each part.

**Goal:** a team clocks work and expenses for one firm, with totals for everyone and each person's pay for the owner only.

**Spec:** `docs/superpowers/specs/2027-01-01-shared-firm-design.md` (rule numbers below refer to it)

**Approach:** entries made for the firm carry `firm: <id>` inside the person's own account. The server reads members' accounts when the Firm page opens, keeps only marked entries, prices them from the firm's own rate history, and sends members totals only.

**Constraints:** no change to existing tables. The live database and site stay as they are until the owner says so. 12px text, 44px controls, 390px wide, reduced motion, accessible.

- [ ] **1. Rules** `types.ts` (`TimeEntry.firm`, `Expense.firm`), `shared/firm.ts`, `tests/firm.test.ts`
  - `RateList { from, tasks, roundUp }`, `MyFirm { id, name, role, owner, people, rates }`
  - `atFirmRate(entry, rates): TimeEntry | null`: rate, name and rounding in force when it started; null for a task the firm never had.
  - `shared(account, firmId, rates)`: the cleaned, marked, finished work and expenses. `firmMonth(people, month)`: each person and the totals. `teamTotals(month)`: null until three people have earned something.
- [ ] **2. Reset and restore** `shared/copies.ts`: restoring never removes firm work, and never shares something again that is now Personal.
- [ ] **3. Server** `backend/migrations/003_shared_firm.sql`, `server/firm.ts`, `server/email.ts`, `vercel.json`, `tests/firm-api.test.ts`
  - `GET /api/firm`, `POST /api/firm`, `PUT /api/firm`, `DELETE /api/firm`, `GET /api/firm/month?month=`, `POST /api/firm/invites`, `DELETE /api/firm/invites/:id`, `POST /api/firm/join`, `POST /api/firm/leave`, `DELETE /api/firm/members/:email`, `GET /api/public/join/:token`
- [ ] **4. Clocking for the firm** `services/useFirm.ts`, `TaskClock`, `TaskForms`, `MyBusinessView`, `App`: the firm's tasks at fixed rates, and Firm, Personal or Not shared on older entries.
- [ ] **5. Firm page, invitation and demo** `components/FirmView.tsx`, `components/Invitation.tsx`, `components/FirmSettings.tsx`, `services/demoFirm.ts`, `tests/firm-screen.test.ts`, `tests/screens.test.ts`
- [ ] **6. Check** full tests, types, build, screenshots, commit, push. Then ask before the live database change.

## Review focus

- A member reads everything the server sends them: nothing about anyone else's name, entries or amounts.
- A member's device sends a made-up rate, task or amount: the firm's list decides, and broken data can't break the owner's page.
- Two people open the same invitation at once: one joins.
- Someone leaves, edits their old entries and rejoins: past totals stay and nothing counts twice.
- The owner changes a rate while a member is offline or mid-task: the work keeps the rate it started with.
