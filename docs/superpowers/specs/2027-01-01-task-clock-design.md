# Task clock, and daily copies instead of Save Points

Step 1 of five. Later steps: shared firm, calendar links, assistant, WhatsApp. Agreed in conversation on 2027-01-01.

## Why

People with task-based work (the example was a law firm) are paid by how long each task takes. They want to say "start" and "finish" and have Halo work out the pay. Firm and personal work must be told apart, because a shared firm account comes next.

Save Points made sense when phones and computers didn't stay in step. They do now, so the page is one more thing to understand. What is still worth having is a way back after a mistake.

## What it does

**Clock, on Today**
- *Start task*: choose a task or type a new one with its hourly rate, optionally a client or case, and Firm or Personal.
- While it runs: time, rate, pay so far, *Finish*, *Switch task*, *Edit*. It keeps running when Halo is closed, and shows on every device.
- One task runs at a time. Starting another finishes the first.
- Today's finished tasks are listed below it. Tap one to fix its times, rate or anything else, or delete it.
- After 12 hours it asks whether you forgot to finish.

**Pay**
- Whole minutes worked x hourly rate / 60. $600 an hour: 60 min $600, 50 min $500, 10 min $100.
- Optional in Settings: round up to 6-minute steps (50 min becomes 54 min, $540).
- A task keeps the rate and rounding it started with, so changing a rate never changes past pay.
- Pay counts on the day the task started, once it is finished.

**Firm or Personal**
- On every task and expense. Anything not marked, including everything from before, is Firm.
- My Business can show Everything, Firm or Personal. Appointments and bonuses are Firm.
- Personal expenses are not counted as tax write-offs.

**Daily copies, in Settings**
- Halo keeps a copy of the account before the first change of each day, for 7 days, and before an earnings reset or a restore.
- *Restore* puts everything back to how it was then. Online bookings and ratings customers made since are kept.

## Not in this step

Sharing with a team, billing clients, starting a task by voice or chat, adding a finished task from scratch.

## Approaches

1. **A new list saved with the account (chosen).** Works offline, syncs and merges like appointments. Needs one new database column, added without touching existing data.
2. Keep entries inside the business profile. No database change, but two devices changing tasks at once would lose one of the changes.
3. A separate table with its own API. Best once a firm shares data, which is step 2. Today it would mean a second way of saving and syncing.

For copies: the server makes them (chosen), so they don't depend on any device or open tab. They reuse the existing `savepoints` table.

## Limits

- Live site and database stay untouched until the owner says so. The new column must exist before the new version runs.
- Halo tabs left open from before the update must keep saving and must never wipe the new list.
- Same rules as the other Today screens: no text under 12px, controls at least 44px, accessible, reduced motion, 390px wide.
