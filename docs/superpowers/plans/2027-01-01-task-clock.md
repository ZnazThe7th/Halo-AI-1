# Task Clock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Built inline in one session; steps use checkboxes.

**Goal:** Start and finish paid tasks from Today, tell firm from personal, and replace Save Points with daily copies.

**Architecture:** `timeEntries` joins the account lists that `AccountSync` saves and merges. Rules live in `shared/tasks.ts` and money in `shared/money.ts`. The server keeps copies in `savepoints` when it saves.

**Spec:** `docs/superpowers/specs/2027-01-01-task-clock-design.md`

## Global Constraints

- Work on `claude/clever-mendel-7wa562`. No live database change, no production deploy, no pull request without the owner's yes.
- Failing test first. Text at least 12px, controls at least 44px, form fields at least 16px.

## Review Focus

- A tab from before the update saves without `timeEntries`: accepted, and the list is unchanged.
- An offline copy from before the update still holds unsaved work: kept, not thrown away.
- Two devices each start a task while offline: both show, and each can be finished.
- The device clock is behind the one that started the task: 0 minutes, never negative pay.
- Restoring an old copy must not lose a booking a customer made since.

## Tasks

- [x] **1. Rules** `types.ts`, `shared/tasks.ts`, `tests/tasks.test.ts`
  `TaskType {id,name,rate}`, `TimeEntry {id,taskTypeId,task,rate,client?,personal?,roundUp?,date,startedAt,finishedAt?}`;
  `minutesWorked(entry, now)`, `taskPay(entry, now)`, `startTask(entries, start, now)`, `finishTask(entry, now)`, `withTimes(entry, {date,start,finish}, now)`, `durationText(min)`, `clockText(ms)`.
- [x] **2. Money** `shared/money.ts`: `earnings` takes `timeEntries`; `onSide(side)` filters; personal expenses are not write-offs. `shared/report.ts`: the spreadsheet, with tasks and a Firm/Personal column.
- [x] **3. Saving** `shared/merge.ts`, `server/db.ts`, `server/app.ts`, `services/sync.ts`, `services/useAccount.ts`, `services/apiService.ts`, `backend/migrations/002_task_clock.sql`.
- [x] **4. Copies** `server/copies.ts`, `shared/copies.ts`: `GET /api/copies`, `POST /api/copies`, `POST /api/copies/:id/restore`. Remove `server/savepoints.ts` and everything only it used.
- [x] **5. Screens** `components/TaskClock.tsx`, `components/TaskForms.tsx`, `components/TaskSettings.tsx`, `components/DailyCopies.tsx`; Today, My Business, Settings, App, demo data, assistant totals.
- [ ] **6. Check** full tests, types, build, screenshots, commit, push. Then ask before the live database change.
