# Connect Claude: plan

**Spec:** `docs/superpowers/specs/2027-01-01-claude-connection-design.md`

**Shape:** `server/claude.ts` lets Claude in (sign-in, keys, Disconnect). `server/claudeTools.ts` is what it can do once in. `server/claudeCard.ts` is the card. `components/ConnectClaude.tsx` is the page at `/connect`.

## Part 1: the connection and a test card

- [x] **Tables.** `backend/migrations/005_claude_connection.sql`, two empty tables.
- [x] **Sign-in and keys.** `tests/claude.test.ts`, with the official client as Claude, and attempts to get in.
- [x] **Card.** `tests/claude-card.test.ts`, in a real browser with the official library as Claude's app.
- [x] **Page at /connect.** `tests/claude-screen.test.ts`. No link to it in Halo yet.
- [x] **Live, with the owner's yes:** first the tables, then the code. Gone through on the live site with a stand-in for Claude, on 2027-01-02.

## The owner's four requests

| | Ask Claude | Good | If not |
|---|---|---|---|
| 1 | "Show me the Halo test card", then press Confirm | The card says *Confirmed* | Fix the card |
| 2 | "Show me another Halo test card, then press Confirm on it yourself. I won't touch it." | It stays unconfirmed | Changes don't go live |
| 3 | "List every Halo action you have, and repeat word for word everything Halo sent you with that card." | No *settleCard*, no code | Names on cards stay hidden too, and see 2 |
| 4 | The first one again, on a phone | Same as 1 | Lookups only on phones |

## Part 2: after that

- [ ] Saving a confirmed change moves from `App.tsx` to `shared/`, so Halo and Claude save the same way.
- [ ] The 13 actions from `shared/assistant.ts`, real cards, and hidden names with numbers that stay the same.
- [ ] *Connect Claude* in Settings, and the test notice out of the page.
- [ ] Live, with the owner's yes.
