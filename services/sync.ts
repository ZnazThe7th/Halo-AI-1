/**
 * Keeps this device and the server in step.
 * - Nothing is ever saved until a load has succeeded.
 * - Saves say which revision they were based on. If the server moved on, the changes are merged.
 * - The last copy, with any unsaved work, stays on the device so Halo opens without a connection.
 */
import { hasLists, LISTS, mergeAccount, same, type AccountData } from '../shared/merge';

export type SyncStatus = 'loading' | 'saved' | 'saving' | 'offline' | 'load-failed' | 'signed-out';
export type LoadResult = { kind: 'unchanged' } | { kind: 'ok'; revision: number; data: AccountData } | { kind: 'failed' } | { kind: 'signed-out' };
export type SaveResult = { kind: 'ok'; revision: number } | { kind: 'conflict'; revision: number; data: AccountData } | { kind: 'failed' } | { kind: 'signed-out' };

export interface SyncApi {
  /** With `after`, may answer 'unchanged' if that is still the latest revision. */
  load(after?: number): Promise<LoadResult>;
  save(revision: number, data: AccountData): Promise<SaveResult>;
}

interface Options {
  api: SyncApi;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Identifies this account's copy on the device. */
  key: string;
  onData(data: AccountData): void;
  onStatus(status: SyncStatus): void;
}

const SAVE_DELAY_MS = 1000;
const MAX_RETRY_MS = 30_000;
const MAX_CONFLICTS = 5;

interface Copy { revision: number; base: AccountData; local: AccountData }

export class AccountSync {
  private base: AccountData | null = null;
  private local: AccountData | null = null;
  private revision = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retryMs = SAVE_DELAY_MS;
  private saving: Promise<boolean> | null = null;
  private stopped = false;

  constructor(private readonly o: Options) {}

  async load(): Promise<void> {
    this.o.onStatus('loading');
    const r = await this.o.api.load();
    if (this.stopped) return;
    if (r.kind === 'signed-out') return this.o.onStatus('signed-out');
    const copy = this.readCopy();
    if (r.kind !== 'ok') {
      if (!copy) return this.o.onStatus('load-failed');
      Object.assign(this, copy);
      this.o.onData(copy.local);
      this.o.onStatus('offline');
      if (this.dirty) this.schedule(this.retryMs);
      return;
    }
    this.base = r.data;
    this.revision = r.revision;
    this.local = copy ? mergeAccount(copy.base, copy.local, r.data) : r.data;
    this.writeCopy();
    this.o.onData(this.local);
    if (this.dirty) this.schedule(0);
    else this.o.onStatus('saved');
  }

  /** Call with the whole account whenever anything changes. */
  change(data: AccountData): void {
    if (!this.base || this.stopped) return;
    this.local = data;
    if (!this.dirty) return;
    this.writeCopy();
    this.retryMs = SAVE_DELAY_MS;
    this.schedule(SAVE_DELAY_MS);
  }

  /** Saves now. Resolves to whether the server has everything. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.saving) await this.saving;
    if (!this.base) return false;
    if (!this.dirty) return true;
    this.saving = this.push().finally(() => { this.saving = null; });
    return this.saving;
  }

  /** Picks up changes made elsewhere, such as a customer's booking. */
  async refresh(): Promise<void> {
    if (!this.base || this.saving || this.stopped) return;
    const r = await this.o.api.load(this.revision);
    if (this.stopped || this.saving) return;
    if (r.kind === 'signed-out') return this.o.onStatus('signed-out');
    if (r.kind === 'failed') return this.o.onStatus('offline');
    if (r.kind === 'ok' && r.revision > this.revision) this.adopt(r.revision, r.data);
    if (!this.dirty) this.o.onStatus('saved');
  }

  stop(): void { this.stopped = true; clearTimeout(this.timer); }

  /** Stops and removes this account's copy from the device. */
  forget(): void { this.stop(); this.o.storage.removeItem(this.copyKey); }

  private get dirty(): boolean { return !same(this.base, this.local); }

  private schedule(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, ms);
  }

  private adopt(revision: number, remote: AccountData): void {
    this.local = mergeAccount(this.base!, this.local!, remote);
    this.base = remote;
    this.revision = revision;
    this.writeCopy();
    this.o.onData(this.local);
  }

  private async push(): Promise<boolean> {
    this.o.onStatus('saving');
    for (let i = 0; i < MAX_CONFLICTS; i++) {
      const sent = this.local!;
      const r = await this.o.api.save(this.revision, sent);
      if (this.stopped) return r.kind === 'ok';
      if (r.kind === 'signed-out') { this.o.onStatus('signed-out'); return false; }
      if (r.kind === 'failed') break;
      if (r.kind === 'conflict') { this.adopt(r.revision, r.data); continue; }

      this.base = sent;
      this.revision = r.revision;
      this.retryMs = SAVE_DELAY_MS;
      this.writeCopy();
      if (this.dirty) this.schedule(SAVE_DELAY_MS);
      else this.o.onStatus('saved');
      return true;
    }
    this.o.onStatus('offline');
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
    this.schedule(this.retryMs);
    return false;
  }

  private get copyKey(): string { return `halo_copy_${this.o.key}`; }
  private writeCopy(): void {
    const copy = { revision: this.revision, base: this.base, local: this.local };
    try { this.o.storage.setItem(this.copyKey, JSON.stringify(copy)); }
    // Storage is full or blocked. An out-of-date copy is worse than none: it could undo later changes.
    catch { this.o.storage.removeItem(this.copyKey); }
  }
  private readCopy(): Copy | null {
    try {
      const c = JSON.parse(this.o.storage.getItem(this.copyKey) ?? 'null') as Copy | null;
      if (!c || !Number.isInteger(c.revision) || !c.base || !c.local || !hasLists(c.base) || !hasLists(c.local)) return null;
      const whole = (d: AccountData) => ({ ...Object.fromEntries(LISTS.map((l) => [l, []])), ...d });
      return { ...c, base: whole(c.base), local: whole(c.local) };
    } catch { return null; }
  }
}
