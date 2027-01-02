# Connect Claude

Step 5 of the list. Ways chosen on 2027-01-01: Claude first and ChatGPT later, and changes are confirmed in Claude. **Approved on 2027-01-01.** The connection and the test card are live since 2027-01-02, without a link in Halo. The five lookups are built on the working branch.

## Why

People who already use Claude want to ask about their Halo day there, and have it do small jobs, without opening Halo.

It fails if anything in Halo changes without the person's tap, if someone else can get into a Halo account through it, or if more client detail reaches Claude than the person was told.

## What the person does

1. In Halo: **Settings > Connect Claude > Copy address**. The steps for Claude are shown next to it.
2. In Claude, on a computer: **Connectors > Add > Add custom connector**, paste the address, then *Connect*.
3. Halo opens and asks them to sign in if needed, then shows one page:

```
Connect Claude to Halo?
Signed in as name@example.com

Claude can see      your calendar, client names, tasks, earnings and expenses
Claude can prepare  the changes you ask for. You confirm each one.
Claude can't see    phone numbers, emails, notes or your team's work

[ Connect ]   [ Cancel ]
```

4. They ask Claude something. It then works in Claude on the web, the computer app and the phone.

Halo's Settings then show *Connected*, when it was last used, and **Disconnect**, which works at once.

## What it does

The same 13 actions as Halo's own assistant, from the same code: 5 that look things up and 8 that prepare a change. What the assistant can't do, Claude can't either: deleting, prices, rates, settings, team, or sending anything to a customer.

A change appears as Halo's own card inside the Claude chat:

```
Halo
Move appointment
Jane Doe, Piano Lesson
Tue, Jan 5, 2:00 PM  ->  Thu, Jan 7, 3:00 PM
No clashes. Halo won't tell Jane, so let them know.
[ Confirm ]  [ Leave as is ]
```

After *Confirm*, the card says what was saved. Halo, if it is open somewhere, picks the change up by itself.

## Rules

1. **Only the button saves.** Saving is a separate action that Claude's app keeps for the card and doesn't show to the AI. Choosing *Always allow* in Claude then only lets the AI make cards.
2. **Halo writes the card**, from the exact record it will save, and keeps it on its own server. *Confirm* sends only the card's number, so a card can't be altered on the way.
3. A card works once, for one hour, for the account it was made for. If the entry changed since, nothing is saved and the card says so.
4. **No card, no changes.** If a Claude app can't show cards, Halo offers only the lookups there.
5. Clashes, working hours, past dates and repeats are handled as in Halo's assistant, by the same code.
6. A name that fits two people is sent back as a question. Halo can't see what the person typed in Claude, so if Claude picks one anyway, the full name on the card is the safeguard.
7. Text written by customers is marked as information, not instructions. If it still misled Claude, rules 1 and 2 stop it from changing anything.
8. Off until the person connects it. Each person connects only their own account. Nobody can connect another team member's.
9. **Only Claude can connect in this step.** Halo sends the sign-in result to Claude's own address and refuses any other, so a look-alike app can't ask for access.

## What Claude receives

Names, dates, times, services, task names and amounts, and only what a question needs. Never phone numbers, emails or notes. Whatever the person types in Claude goes to Claude, as always.

With *Hide client names from the AI* on, Claude gets a code such as "Client K7QM2PX" from Halo, and its answers say that too. A client keeps the same code for as long as Claude is connected. It is worked out from the connection each time, because a plain number would move to someone else when a client is added or removed, and keeping a list would mean storing one more copy of names. The card still shows the real name, if the first try (below) shows that this stays out of the AI's sight. If it doesn't, the card shows the number as well.

What was looked up stays in the person's Claude chat. Disconnecting stops new access but doesn't delete it there. Halo says this on the page where they connect.

Anthropic says that what a connection returns isn't used to train Claude on personal plans, but that text copied into the chat may be, if the person allows training. Claude's own answers, which repeat names and times, aren't clearly covered. So the page suggests turning that setting off in Claude. Halo can't see or change it.

## Approaches

1. Confirm in Halo. The safest, but means opening Halo each time. Not chosen.
2. **Confirm in Claude, on Halo's card (chosen).** The owner chose confirming in Claude. Halo's own button was added to that choice because Claude's built-in question can be switched to *Always allow*.
3. Confirm in Claude, with Claude's own question only. Less to build, but after *Always allow* nothing would ask.
4. Answers only. Not chosen.

## Try it for real first

Two things can't be known from the documentation, and the builder can't sign in to Claude:

- that the AI really can't press or see the card's button, and
- that the card shows properly on a phone.

So the first thing built is the whole connection with one harmless test card that changes nothing. Claude can't reach Halo's login-protected preview, so this goes on the live site without a link in Settings. The owner adds it to their own Claude and tries four short requests, one of which asks Claude to confirm the card by itself.

**If the AI can press the button, changes don't go live.** Only the lookups do, and the choice comes back to the owner.

## Decided by the builder

- New empty tables, closed to everyone but the server: connections, with their keys stored only as fingerprints that can't be turned back into the key, and cards waiting for an answer. Nothing existing changes. Used and expired cards are deleted. Daily copies never include any of this.
- The address is `https://halo-assistant.app/mcp`. Sign-in follows the published standard for these connections (OAuth 2.1 with PKCE). Claude's key lasts one hour and is renewed with a key that changes every time. Reusing an old one ends the connection.
- A connection unused for 90 days ends. Resetting the Halo password ends it at once.
- At most 180 requests an hour for each person, like the assistant.
- The official library answers Claude. The small script inside the card is Halo's own, because the library's version is 260 KB for each card. It is tested against the official library playing Claude's side.
- The card's button also needs a code that Halo puts only in the hidden part of its answer. That is a second lock, in case an AI ever finds the button's action.
- One connection for each person. Connecting again replaces the one from before.
- Times follow the time zone saved in Halo, because Claude doesn't pass on where the person is.
- The code that saves a confirmed change moves from the screen to a shared place, so Halo and Claude save in exactly the same way.
- Halo pays nothing for this. The person uses their own Claude plan.

## How we'll know it works

- Tests that try to get in: a wrong, expired, reused or someone else's key, a changed return address, a card from another account, a card used twice, a card whose appointment has changed.
- The saved result from Claude is compared with the saved result from Halo for all 8 changes.
- The full existing test suite, the accessibility checks on both new screens, and the card in light and dark.
- The owner's own try in real Claude, on a computer and a phone, before Settings shows it to anyone.

## Order

1. Connection, sign-in page and test card. **Needs the owner's yes for the new tables and for going live without a link.**
2. The five lookups, on the branch, and live with the owner's yes. Moved forward on 2027-01-02, because the owner asked Claude about their calendar. They are the same whether the AI can press the button or not.
3. The owner's four requests, to settle the button. After that the 8 changes, the real card and Settings, on the branch.
4. Live, with the owner's yes.

## Not in this step

- ChatGPT. OpenAI lists private connections for its Business, Enterprise and Edu plans on the web. Most of this work carries over.
- Being listed in Claude's public directory, which needs a review by Anthropic.
- Team totals, deleting, and messages to customers.
- WhatsApp.

## Sources

- [Adding a connection, and plans](https://claude.com/docs/connectors/custom/remote-mcp)
- [Cards, their buttons and permissions](https://claude.com/docs/connectors/interactive)
- [Actions kept from the AI](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html)
- [Sign-in requirements](https://claude.com/docs/connectors/building/authentication)
- [Claude and training](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training), known from a search summary because the page couldn't be opened from here
- [Limits](https://claude.com/docs/connectors/building)
