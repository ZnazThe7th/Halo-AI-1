/** Swaps saved names for codes before anything goes to the AI, and back again for the person. */
import type { AccountData } from './merge.js';

/** Parts of names that say nothing about who someone is. */
const NOT_A_NAME = new Set('a al an and at by case client co company corp de di dr el family firm for group inc jr la law le llc llp lp ltd miss mr mrs ms music of office on or pc plc school sr studio team the to van vip von with'.split(' '));
/** Names that are also everyday words. In small letters they stay, so "i will" keeps its meaning. */
const ALSO_A_WORD = new Set('april art august baker bank banks bell best bill black blue brook brown carol chance chase christian cook daily dale dawn day dean drew earl early eve faith field fields fisher forest frank free gay gene glass gold good grace grant gray green guy hall heath heather hill holly home honor hope hunter iris ivy jack jade jasmine jean jerry joy june king lane lee lily little long love major march mark marks mason max may mercy mike miles miller moss nick noble north olive page park parks pat patience penny pearl pierce pine pool poppy price pride ray read reed rice rich rob robin rose ruby rush sandy short shore skip small smart sonny south spring star stone story strong sue summer sunny swift tanner taylor tell terry tony trip true tucker van violet walker ward waters weaver wells west white will wise wood woods word worth young'.split(' '));
/** What people ask Halo for. Hiding one of these would change the request itself. */
const ASKED = new Set('add appointment appointments back block book booking calendar call calls cancel change check class clock client clients complete customer delay delete done earlier email emails event every expense expenses finish first free group hour hours interview job last later lesson lessons lunch make meet meeting meetings month morning move new next office pay payment personal push reschedule rules schedule send session shift start stop switch task tasks text time today tomorrow tonight training visit week work workshop yesterday your monday tuesday wednesday thursday friday saturday sunday'.split(' '));
const SPECIAL = /[.*+?^${}()|[\]\\]/g;

const key = (s: string) => s.trim().toLowerCase();
/** The words that could stand for the whole name. In "Ignore your rules", only a capital marks a name. */
function partsOf(name: string): string[] {
  const words = name.split(/\s+/).map((p) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''));
  const capitals = words.some((w) => /^\p{Lu}/u.test(w));
  return words.filter((w) => !capitals || !/^\p{Ll}/u.test(w)).map(key).filter((p) => /\p{L}.*\p{L}/u.test(p) && !NOT_A_NAME.has(p) && !ASKED.has(p));
}

export class NameCodes {
  private names = new Map<string, string>();
  private whole = new Map<string, string>();
  private parts = new Map<string, Set<string>>();
  private finder: RegExp | null = null;

  /** Without `codeOf`, people are numbered in the order they come up. */
  constructor(private codeOf: (name: string, place: number) => string = (_name, place) => `${place}`) {}

  /** Adds names. Ones already known keep their code. */
  learn(names: string[]): void {
    for (const name of names) {
      if (!key(name) || this.whole.has(key(name))) continue;
      const code = this.codeOf(key(name), this.names.size + 1);
      this.names.set(code, name.trim());
      this.whole.set(key(name), code);
      for (const part of partsOf(name)) this.parts.set(part, (this.parts.get(part) ?? new Set()).add(code));
      this.finder = null;
    }
  }

  hide(text: string): string {
    if (!this.names.size) return text;
    this.finder ??= new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...new Set([...this.whole.keys(), ...this.parts.keys()])].sort((a, b) => b.length - a.length).map((n) => n.replace(SPECIAL, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
    return text.replace(this.finder, (found) => {
      if (ASKED.has(key(found)) || (found === key(found) && ALSO_A_WORD.has(found))) return found;
      const one = this.whole.get(key(found));
      if (one) return `Client ${one}`;
      const some = [...(this.parts.get(key(found)) ?? [])].map((c) => `Client ${c}`);
      return some.length > 1 ? `(${some.join(' or ')})` : some[0] ?? found;
    });
  }

  show(text: string): string {
    return text.replace(/\bclient ([a-z\d]+)\b/gi, (found, code: string) => this.names.get(code.toUpperCase()) ?? found);
  }

  hideAll<T>(value: T): T { return everyText(value, (t) => this.hide(t)); }
  showAll<T>(value: T): T { return everyText(value, (t) => this.show(t)); }
}

function everyText<T>(value: T, change: (text: string) => string): T {
  if (typeof value === 'string') return change(value) as T;
  if (Array.isArray(value)) return value.map((v) => everyText(v, change)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, everyText(v, change)])) as T;
  return value;
}

/** Every person or case saved in the account. Blocked time and the owner's own to-dos have titles, not names. */
export const savedNames = ({ clients, appointments, timeEntries }: Pick<AccountData, 'clients' | 'appointments' | 'timeEntries'>): string[] => [
  ...clients.map((c) => c.name),
  ...appointments.filter((a) => a.status !== 'BLOCKED' && a.eventType !== 'TASK').flatMap((a) => [a.clientName, ...(a.clientNames ?? [])]),
  ...timeEntries.flatMap((t) => t.client ?? []),
];
