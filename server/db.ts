import { createHash, randomInt } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AccountData } from '../shared/merge.js';
import { HttpError } from './http.js';

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

export interface Account extends AccountData { email: string; revision: number }
interface UserRow {
  email: string; revision: number; business_profile: AccountData['businessProfile'];
  clients: AccountData['clients'] | null; appointments: AccountData['appointments'] | null; expenses: AccountData['expenses'] | null;
  ratings: AccountData['ratings'] | null; bonus_entries: AccountData['bonusEntries'] | null; time_entries: AccountData['timeEntries'] | null;
}
const ACCOUNT_COLUMNS = 'email,revision,business_profile,clients,appointments,expenses,ratings,bonus_entries,time_entries';
const MAX_TRIES = 20;

const toAccount = (r: UserRow): Account => ({
  email: r.email, revision: r.revision, businessProfile: r.business_profile,
  clients: r.clients ?? [], appointments: r.appointments ?? [], expenses: r.expenses ?? [], ratings: r.ratings ?? [], bonusEntries: r.bonus_entries ?? [], timeEntries: r.time_entries ?? [],
});

export class Db {
  constructor(readonly client: SupabaseClient) {}

  /** Uses the service role key, which skips row security. It must never reach a browser. */
  static fromEnv(): Db | null {
    const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
    if (!SUPABASE_URL?.startsWith('http') || !SUPABASE_SERVICE_ROLE_KEY) return null;
    return new Db(createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }));
  }

  /** First matching row or null. Database failures are thrown, never mistaken for "not found". */
  async one<T>(table: string, columns: string, match: Record<string, unknown>): Promise<T | null> {
    const { data, error } = await this.client.from(table).select(columns).match(match).limit(1);
    if (error) throw error;
    return (data as T[])[0] ?? null;
  }

  async account(match: { email: string } | { booking_slug: string }): Promise<Account | null> {
    const row = await this.one<UserRow>('user_data', ACCOUNT_COLUMNS, match);
    return row && toAccount(row);
  }

  /** Writes only if nobody else has since `revision`. Returns the new revision, or null if someone has. A missing list stays as it is. */
  async saveAccount(email: string, revision: number, d: AccountData): Promise<number | null> {
    const { data, error } = await this.client.from('user_data').update({
      business_profile: d.businessProfile, clients: d.clients, appointments: d.appointments, expenses: d.expenses,
      ratings: d.ratings, bonus_entries: d.bonusEntries, time_entries: d.timeEntries, revision: revision + 1, updated_at: new Date().toISOString(),
    }).eq('email', email).eq('revision', revision).select('revision');
    if (error) throw error;
    return data.length ? data[0].revision : null;
  }

  /** Applies a change to the latest copy, starting again if someone else changed it meanwhile. */
  async updateAccount(find: () => Promise<Account | null>, change: (a: Account) => AccountData): Promise<void> {
    for (let i = 0; i < MAX_TRIES; i++) {
      const account = await find();
      if (!account) throw new HttpError(404, 'Not found');
      if (await this.saveAccount(account.email, account.revision, change(account)) !== null) return;
      await new Promise((r) => setTimeout(r, randomInt(5, 40)));
    }
    throw new HttpError(503, 'Halo is busy. Please try again.');
  }

  async limit(name: string, subject: string, max: number, windowSeconds: number): Promise<void> {
    const { data, error } = await this.client.rpc('hit_rate_limit', { p_key: `${name}:${sha256(subject)}`, p_max: max, p_window_seconds: windowSeconds });
    if (error) throw error;
    if (!data) throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.');
  }
}
