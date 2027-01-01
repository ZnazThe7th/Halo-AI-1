# Shared firm

Step 2 of five, after the task clock. Later steps: calendar links, assistant, WhatsApp.
Direction and single rate agreed in conversation on 2027-01-01. This document is waiting for approval.

## Why

Halo is being built for a firm. People there are paid by task and time. They should each clock their own work and expenses, and see the firm's contributions as a whole, without giving up what is personal. The owner should see what the firm brings in without chasing anyone for hours.

It fails if a personal entry ever reaches the firm, if someone learns a colleague's pay from a screen, or if firm totals change because a person tidied up their own account.

## Decided by the owner

- One rate per task. The firm total adds up what people brought in, and "pay" means the amount each person brought in.
- Everyone sees the firm total. Only the owner sees each person's pay.
- Personal entries are private, even from the owner.
- Everyone has their own sign-in.

## What people see

**Start a firm** (Settings). Enter a name. You become the owner. Your task list and rounding setting are copied as the firm's.

**Invite.** Send an email or copy a link. A link works once, for 7 days, and can be cancelled. It opens `/join/<code>`, which shows the firm, who owns it and what will be shared, before asking the person to sign in or create an account. Nothing happens until they press *Join*. The owner then sees their name and email, and can remove them.

**Clock work.** The choice stays *Firm* or *Personal*. *Firm* offers the firm's tasks at the firm's rates, shown but not editable. *Personal* offers the person's own tasks. Expenses have the same choice.

**Firm page.** Opens from the menu on a computer and from the top of Business on a phone, so the phone menu stays at five. It moves month by month.

    Smith & Co                    January
    Brought in   $12,400
    Expenses        $850
    Hours          31 h

    Only you see this part
    Alex    14 h    $6,200    $300
    Sam     17 h    $6,200    $550
    [ Invite someone ]

- The owner can open a person to see that month's firm tasks (with client or case, times and amount) and firm expenses. They can't change them.
- A member sees the three totals, who the owner is, and how many people are in the firm. The server never sends them anyone else's name, entries or amounts.
- The demo includes an example firm.

**Leave.** A member can leave, and the owner can remove someone. They keep their account and their entries. The firm keeps what was clocked until then. The owner can close the firm, which ends sharing for everyone and deletes the firm's page and kept records. Everybody's own entries stay.

## Rules

1. **Only entries made for the firm are shared.** Each carries the firm's mark, added when someone chooses *Firm* while in that firm. Entries from before joining have no mark, so they are never shared, even though My Business calls them Firm. Changing an entry to *Personal* removes the mark.
2. **Tasks and expenses only.** Appointments, bonuses, clients and notes are never shared, because they can't be marked Personal today.
3. **Members see a month's totals once three people have finished firm work in it.** With fewer, subtracting your own amount gives away someone else's. Until then the page says why it is empty. Rough guesses are still possible in a small firm, and the owner is told so when starting one.
4. **The firm's list sets the amount.** The server uses the rate and rounding that applied when the task started, not what the member's device sends. Changing a rate never changes past work. The person's own screens show the same amount.
5. **Finished tasks count in the month they started,** as in the task clock.
6. **Resetting earnings or restoring a daily copy doesn't alter firm work.** A reset leaves firm entries in place. A restore brings back missing ones and keeps newer ones.
7. **What a person leaves behind is frozen** when they leave. If they rejoin, nothing is counted twice.
8. One firm per person, up to 25 people. One owner, who can't leave without closing the firm.

## Approaches

1. **Everyone keeps their own account; the server adds up the marked entries when the Firm page opens (chosen).** One copy of each entry, works offline as today, and personal entries never leave the person's account. Opening the page reads every member's account, which is fine at this size.
2. One shared account. Least work, but everybody would see everything, so it can't keep pay or personal entries private.
3. A separate shared list of firm entries. Faster for large firms, but each entry would live in two places, or the clock would stop working offline.

## Limits

- Three new, empty tables: firms, members and invites. Existing tables and data are not changed. The owner is asked before they are added to the live database, and again before release.
- Same closed access as the other tables: only Halo's server can read them. Codes are stored as hashes. Invites are rate limited.
- Tabs open from before the update keep working. What they add isn't marked, so it isn't shared until the person marks it.
- Without a connection the clock uses the last known firm list. The Firm page needs a connection.
- Same screen rules as before: no text under 12px, controls at least 44px, accessible, reduced motion, 390px wide.

## Not in this step

A separate pay rate, a different rate per person, shared clients or calendars, paying people, invoices, approving hours, several owners or handing the firm over.

## Left to the builder

Names of tables and routes, how rate history is stored, and wording, as long as the rules above hold. Rules 1, 3, 4, 6 and 7 each need a test through the real API, including one that reads everything a member is sent and finds nothing about anyone else.
