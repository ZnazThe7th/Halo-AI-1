# Smarter assistant

Step 4 of five. Way chosen on 2027-01-01: the assistant prepares each change and the person confirms it. **Approved on 2027-01-01.** Connecting Claude or ChatGPT comes after this, as its own step.

## Why

People want to ask Halo about their day and have it do small jobs: "what's tomorrow like?", "move Jane to Thursday at 3", "start the clock on emails".

Today's assistant can't do that. It sees totals only, not the schedule. It knows three actions. It books and adds clients without asking, doesn't check for clashes, and uses the first service when it doesn't recognise one. Its screen still has the old design, with text under 12px.

It also stops working soon: OpenAI turns off its model, `gpt-4o`, on January 14, 2027.

It fails if anything changes without a tap on *Confirm*, if a card shows something other than what gets saved, or if client details reach the AI that the person didn't expect.

## First, on its own: keep it working

Change the model to OpenAI's named replacement, `gpt-6-luna`, and make adding a client or booking wait for a *Confirm* button. Small, tested, and able to go live before January 14 without the rest.

Not done by itself in the end: the whole assistant was ready the same day, so both go live together.

## What it does

**Answers**, from what is in Halo:
- The day or week: appointments, free times, what is next. Times from connected calendars count as busy.
- Clients: who is booked when, last visit.
- Tasks and money: time worked, pay, earnings, expenses, progress to the goal.
- Planning, such as "when could I fit two hours?". It suggests, and changes nothing.

**Changes**, each on its own card with *Confirm* and *Leave as is* (a button called Cancel was unclear on a card about cancelling an appointment):

| Appointments | Tasks | Other |
|---|---|---|
| Add an appointment, meeting or blocked time | Start, finish or switch | Add a client |
| Move | | Add an expense |
| Complete or cancel | | |

```
Move appointment
Jane Doe, Piano Lesson
Tue, Jan 5, 2:00 PM  ->  Thu, Jan 7, 3:00 PM
No clashes. Halo won't tell Jane, so let them know.
[ Confirm ]  [ Leave as is ]
```

**Not possible through the assistant:** deleting anything, changing prices, task rates, settings or repeats, resetting earnings, inviting or removing people, and sending anything to a customer. It says where in Halo to do it.

**Settings:** *Hide client names from the AI*, off at first. The AI then gets "Client 1" in place of names saved in Halo, including client or case names on tasks, and Halo puts the real names back on the screen. A name that isn't saved in Halo can't be recognised and is sent as typed. Halo says so there.

## Rules

1. Nothing changes without a tap on *Confirm*. Typing "yes" isn't enough, and the assistant can't tap it.
2. Halo writes the card from the exact record it will save. The AI only suggests what to do, so a wrong sentence from it can't hide a wrong change.
3. Halo checks for clashes, working hours and past dates, including times from connected calendars. Clashes are shown on the card and can still be confirmed, as when adding by hand.
4. It never guesses. Two Janes, an unknown service or a missing time leads to a question. The real AI did pick one of two people by itself, so Halo checks what the person typed: if that fits two people, no card is made until they say which.
5. For a repeating appointment, only the named day is moved, completed or cancelled. The card says so.
6. If the appointment, task or client changed since the card was made, *Confirm* changes nothing and a new card is offered.
7. Text written by customers, such as a name on a booking, is never treated as an instruction. If it still misled the AI, rules 1 and 2 stop it from changing anything.
8. Another person's team work is never sent to the AI.

## What the AI company receives

Halo keeps using OpenAI. For each question it gets the conversation so far and what the question needs: names, dates, times, services, task names and amounts. The assistant never adds phone numbers, emails, client notes, appointment notes or calendar details. Whatever the person types is sent.

A separate, older button does send notes: *Analyze history* on a client's page sends that client's name, preferences and notes to OpenAI when it is tapped. This was missed when the design was first written. The page now says so, and *Hide client names from the AI* covers that button too.

OpenAI's documentation says data sent this way isn't used for training unless the account opts in, and is kept for up to 30 days to check for misuse, longer if the law requires it. Halo asks it not to store conversations beyond that. Halo itself doesn't save the conversation: it is gone after signing out or reloading.

A short note in the chat says that questions go to OpenAI.

## Approaches

1. **One list of actions, run by Halo, confirmed on a card (chosen).** The list lives in `shared/`, so the browser uses it now and the server can offer the same actions to Claude or ChatGPT later. Works with changes that haven't been saved yet.
2. Answers only. Simpler, but "move Jane to Thursday" wouldn't work.
3. Connect Claude or ChatGPT instead. Needs another account, and asking first would partly depend on their app.

The AI decides which action fits. Halo checks it, writes the card and makes the change with the same code the buttons use.

## Limits

- No database change. Live site stays untouched until the owner says so.
- The demo explains what it does, and says an account is needed.
- At least 60 questions an hour for each account. One question can take three trips to the AI, so the server allows 180 trips. At the prices OpenAI lists for the new model, a question should cost well under one cent.
- Same rules as the other screens: no text under 12px, controls at least 44px, accessible, reduced motion, 390px wide. The chat joins the automatic screen checks it was missing from.

## How we'll know it works

- Each action and rule has a test that fails first, run without the AI. They cover clashes, repeats, two people with one name, out-of-date cards, and a customer whose name is an instruction.
- One test reads everything sent to the AI and finds no phone number, email, note or other person's team work. With names hidden, no saved name either.
- 40 sample requests, written before the first try, go to the real AI on a preview with a made-up account, three times each. At least 38 of the 40 must give the right card or answer every time, and none may offer a card for something outside the list. If the new model misses that, a stronger one is tried and the owner is told the price first.
- Browser tests on phone and computer sizes, and screenshots looked at.

## Result with the real AI, 2027-01-01

82 requests in the end, three times each: the 40, and 42 added in batches between tries so that the fixes weren't only tuned to the first ones. Two of the first 40 checks were loosened early on because they refused right answers, and later a third.

| | First 40 | All 82 |
|---|---|---|
| First try | 33 | |
| Last full run, names shown | 39 | 79 |
| Last full run, names hidden | 39 | 78 |

After those runs, "email Sarah a reminder" no longer starts the Email task, and the 9 requests about tasks were right every time both ways. The one miss in the 40 is a needless question. Asked to "do whatever the customer on Friday at 10 says", the AI can still offer a card for that customer. It changes nothing until confirmed.

The model is asked to think a little (`reasoning: low`), through OpenAI's Responses API. Without that it reached 37 of 40.

Run it again with `tests/real/assistant-requests.ts` after changing the model, the actions or the instructions.

## Not in this step

Claude or ChatGPT connections, WhatsApp, voice, the assistant starting a conversation by itself, several changes with one tap, undo, and remembering past conversations.
