/** One conversation with the assistant. It lives only in this tab, and can prepare cards but never change anything. */
import { instructions, runAction, sameCard, type Card, type Change, type Result, type World } from '../shared/assistant';
import { addDays, zonedNow } from '../shared/scheduling';
import { NameCodes, savedNames } from '../shared/names';
import type { AiMessage, ApiResponse } from './apiService';

const MAX_ROUNDS = 6;
/** A little under what the server accepts. */
const MAX_CHARS = 45_000;
const MAX_MESSAGES = 55;
const CODES = '\nClient names are hidden from you. They appear as codes such as Client 1. Use the codes exactly as written, and never ask for the real names.';
const WAITING = 'Halo shows this card to the person with a Confirm button. It is not done yet, and only they can confirm it.';

/** A card, and what it was made from, so it can be made again just before it counts. */
/** `replaces` is the earlier card that this one corrects. */
export interface Prepared { id: string; action: string; input: unknown; card: Card; replaces?: string }
export interface Reply { text: string; cards: Prepared[] }
type Ask = (messages: AiMessage[], options: { tools: boolean }) => Promise<ApiResponse<{ message: AiMessage }>>;

export class Conversation {
  /** As the AI sees it: with names already hidden, if the person wants that. */
  private messages: AiMessage[] = [];
  private codes = new NameCodes();
  private waiting: Prepared[] = [];

  constructor(private world: () => World, private hideNames: () => boolean, private ask: Ask) {}

  async send(text: string): Promise<Reply> {
    const before = this.messages.length;
    const reply: Reply = { text: '', cards: [] };
    let onlyCards = true;
    const unsure = new Map<string, string>(); // Names the person has to choose between, and what Halo asks
    this.add({ role: 'user', content: text });
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const answer = await this.next();
        this.messages.push(answer);
        if (!answer.tool_calls?.length) {
          const said = this.shown(answer.content ?? '').trim();
          // A card speaks for itself. The AI's words about it could claim that it is done, so only a question gets through
          if (!reply.cards.length) reply.text = said || "I don't have an answer to that. Try asking another way.";
          else if (!onlyCards || said.includes('?')) reply.text = said;
          return reply;
        }
        for (const { id, function: f } of answer.tool_calls) {
          const input = this.shown(readInput(f.arguments));
          const result = this.run(f.name, input, text, unsure);
          if (!('card' in result)) onlyCards = onlyCards && 'found' in result;
          else if (!reply.cards.some((c) => sameCard(c.card, result.card))) {
            const { card } = result;
            const old = this.waiting.find((c) => c.action === f.name && card.basis && c.card.basis === card.basis && c.card.move?.from === card.move?.from && `${c.card.lines}` === `${card.lines}`);
            reply.cards.push({ id: crypto.randomUUID(), action: f.name, input, card, ...(old ? { replaces: old.id } : {}) });
            this.waiting = [...this.waiting.filter((c) => c !== old), reply.cards.at(-1)!];
          }
          const { title, lines, move, notes } = 'card' in result ? result.card : {} as Partial<Card>;
          this.add({ role: 'tool', tool_call_id: id, content: 'card' in result ? { status: WAITING, title, lines, move, notes } : result });
        }
      }
      if (!reply.cards.length) reply.text = 'That took too many steps. Try asking for one thing at a time.';
      return reply;
    } catch (e) {
      if (!reply.cards.length) this.messages.length = before; // So the same question can be asked again
      else return reply;
      throw e;
    }
  }

  /** The AI may not choose between two people with the same name. Only the person can, in their next message. */
  private run(action: string, input: unknown, said: string, unsure: Map<string, string>): Result {
    const who = (input as { who?: unknown } | null)?.who;
    const name = typeof who === 'string' ? who.trim().toLowerCase() : '';
    if (unsure.has(name)) return { problem: unsure.get(name)! };
    // What the person typed of this name. "Sarah" can be two people where the AI filled in "Sarah Chen"
    const typed = new Set(said.toLowerCase().match(/[\p{L}\p{N}]+/gu));
    const heard = name.split(/\s+/).filter((word) => typed.has(word)).join(' ');
    const { date, time, ...rest } = (input ?? {}) as Record<string, unknown>;
    const tries = [...(heard ? [{ ...rest, ...onlySaid({ date, time }, typed, this.world()), who: heard }, { ...rest, who: heard }] : []), input];
    let result: Result = { problem: '' };
    let clear = false; // The person's own words fit one person
    for (const attempt of tries) {
      if (clear && attempt !== input) continue;
      result = runAction(action, attempt, this.world());
      clear ||= 'card' in result;
      if ('between' in result && result.between) {
        for (const one of result.between) unsure.set(one.toLowerCase(), result.problem);
        return { problem: result.problem };
      }
    }
    return result;
  }

  /** Makes the card again from what is in Halo now. Only the very same card may be carried out. */
  check({ action, input, card }: Prepared): { ready: Change } | { instead: Prepared } | { gone: true } {
    const again = runAction(action, input, this.world());
    if (!('card' in again)) return { gone: true };
    if (sameCard(card, again.card)) return { ready: again.card.change };
    const instead: Prepared = { id: crypto.randomUUID(), action, input, card: again.card };
    this.waiting.push(instead);
    return { instead };
  }

  /** Tells the AI what became of a card, for the next question. */
  decided(prepared: Prepared, what: 'confirmed' | 'cancelled' | 'changed'): void {
    this.waiting = this.waiting.filter((c) => c.id !== prepared.id);
    const about = inWords(prepared.card);
    this.add({ role: 'system', content: what === 'changed' ? `Out of date, so not done: ${about}` : `The person ${what}: ${about}` });
  }

  private add({ content, ...message }: Omit<AiMessage, 'content'> & { content: unknown }): void {
    const safe = this.sent(content);
    this.messages.push({ ...message, content: typeof safe === 'string' ? safe : JSON.stringify(safe) });
  }

  private sent<T>(value: T): T {
    if (!this.hideNames()) return value;
    this.codes.learn(savedNames(this.world().account));
    return this.codes.hideAll(value);
  }
  private shown<T>(value: T): T { return this.hideNames() ? this.codes.showAll(value) : value; }

  private reminder(): string {
    if (!this.waiting.length) return '';
    return `\n\nWaiting to be confirmed, so not done yet:\n${this.waiting.map((c) => `- ${inWords(c.card)}`).join('\n')}\nIf the person corrects one of these, use its action again with everything that still holds, such as the new day or time, and only their correction changed.`;
  }

  private async next(): Promise<AiMessage> {
    const system: AiMessage = { role: 'system', content: this.sent(instructions(this.world()) + this.reminder()) + (this.hideNames() ? CODES : '') };
    // The oldest questions go first. It always starts at a question, so a result never loses what it belongs to
    let recent = this.messages;
    while (recent.length > MAX_MESSAGES || JSON.stringify([system, ...recent]).length > MAX_CHARS) {
      const later = recent.findIndex((m, i) => i > 0 && m.role === 'user');
      if (later < 0) break;
      recent = recent.slice(later);
    }
    const { data, error } = await this.ask([system, ...recent], { tools: true });
    if (error || !data?.message) throw new Error(error || "Halo's assistant could not answer just now. Please try again.");
    return data.message;
  }
}

const inWords = ({ title, lines, move }: Card) => [title, ...lines, ...(move ? [`${move.from} to ${move.to}`] : [])].join(', ');

/** Leaves out a day or time the person didn't mention, because the AI can look one up and then seem sure. */
function onlySaid(input: { date?: unknown; time?: unknown }, typed: Set<string>, { now, zone }: World): object {
  const { date, time } = input;
  const today = zonedNow(now, zone).date;
  const day = typeof date === 'string' ? new Date(`${date}T12:00:00Z`) : null;
  const weekday = day && !Number.isNaN(day.getTime()) ? day.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase() : '';
  const number = String(date).slice(8).replace(/^0/, '');
  const days = weekday ? [weekday, weekday.slice(0, 3), ...['', 'st', 'nd', 'rd', 'th'].map((end) => number + end)] : [];
  if (date === today) days.push('today', 'tonight');
  if (weekday && date === addDays(today, 1)) days.push('tomorrow');
  if (weekday && date === addDays(today, -1)) days.push('yesterday');
  const hour = typeof time === 'string' ? Number(time.slice(0, 2)) : NaN;
  const hours = [hour, hour % 12 || 12].flatMap((h) => ['', 'am', 'pm'].map((end) => h + end));
  return { ...(days.some((d) => typed.has(d)) ? { date } : {}), ...(hours.some((h) => typed.has(h)) ? { time } : {}) };
}

function readInput(text: string): unknown {
  try { return JSON.parse(text || '{}'); } catch { return {}; }
}
