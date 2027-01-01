# Shared team: build plan

> Built inline, one task at a time, with a failing test before each part.

**Goal:** a team clocks work and expenses for one team, with totals for everyone and each person's pay for the owner only.

**Spec:** `docs/superpowers/specs/2027-01-01-shared-team-design.md` (rule numbers below refer to it)

**Approach:** entries made for the team carry `team: <id>` inside the person's own account. The server reads members' accounts when the Team page opens, keeps only marked entries, prices them from the team's own rate history, and sends members totals only.

**Constraints:** no change to existing tables. The live database and site stay as they are until the owner says so. 12px text, 44px controls, 390px wide, reduced motion, accessible.

- [x] **1. Rules** `types.ts` (`TimeEntry.team`, `Expense.team`), `shared/team.ts`, `tests/team.test.ts`
  - `RateList { from, tasks, roundUp }`, `MyTeam { id, name, role, owner, people, rates }`
  - `atTeamRate(entry, rates): TimeEntry | null`: rate, name and rounding in force when it started; null for a task the team never had.
  - `sharedWork(account, teamId, rates)`: the cleaned, marked, finished work and expenses. `teamMonth(people, month)`: each person and the totals. `sharedTotals(month)`: null until three people have earned something.
- [x] **2. Reset and restore** `shared/copies.ts`: restoring never removes team work, and never shares something again that is now Personal.
- [x] **3. Server** `backend/migrations/003_shared_team.sql`, `server/team.ts`, `server/email.ts`, `vercel.json`, `tests/team-api.test.ts`
  - `GET /api/team`, `POST /api/team`, `PUT /api/team`, `DELETE /api/team`, `GET /api/team/month?month=`, `POST /api/team/invites`, `DELETE /api/team/invites/:id`, `POST /api/team/join`, `POST /api/team/leave`, `DELETE /api/team/members/:email`, `GET /api/public/join/:token`
- [x] **4. Clocking for the team** `services/useTeam.ts`, `TaskClock`, `TaskForms`, `MyBusinessView`, `App`: the team's tasks at fixed rates, and Team, Personal or Not shared on older entries.
- [x] **5. Team page, invitation and demo** `components/TeamView.tsx`, `components/Invitation.tsx`, `components/TeamSettings.tsx`, `services/demoTeam.ts`, `tests/team-screen.test.ts`, `tests/screens.test.ts`
- [x] **6. Check** full tests, types, build, screenshots, commit, push. Then ask before the live database change.

## Review focus

- A member reads everything the server sends them: nothing about anyone else's name, entries or amounts.
- A member's device sends a made-up rate, task or amount: the team's list decides, and broken data can't break the owner's page.
- Two people open the same invitation at once: one joins.
- Someone leaves, edits their old entries and rejoins: past totals stay and nothing counts twice.
- The owner changes a rate while a member is offline or mid-task: the work keeps the rate it started with.
