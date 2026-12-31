/**
 * Keeps this device and the server in step.
 * - Nothing is ever saved until a load has succeeded.
 * - Saves say which revision they were based on. If the server moved on, the changes are merged.
 * - Unsaved work is kept on the device until the server has it.
 */
import { LISTS, mergeAccount, same, type AccountData } from '../shared/merge';

export type SyncStatus = 'loading' | 'saved' | 'saving' | 'offline' | 'load-failed' | 'signed-out';
export type LoadResult = { kind: 'ok'; revision: number; data: AccountData } | { kind: 'failed' } | { kind: 'signed-out' };
export type SaveResult = { kind: 'ok'; revision: number } | { kind: 'conflict'; revision: number; data: AccountData } | { kind: 'failed' } | { kind: 'signed-out' };

export interface SyncApi {
  load(): Promise<LoadResult>;
  save(revision: number, data: AccountData): Promise<SaveResult>;
}

interface Options {
  api: SyncApi;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Identifies the account's unsaved work on this device. */
  key: string;
  onData(data: AccountData): void;
  onStatus(status: SyncStatus): void;
}

const SAVE_DELAY_MS = 1000;
const MAX_RETRY_MS = 30_000;
const MAX_CONFLICTS = 5;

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
    if (r.kind !== 'ok') return this.o.onStatus(r.kind === 'signed-out' ? 'signed-out' : 'load-failed');

    const draft = this.readDraft();
    this.base = r.data;
    this.revision = r.revision;
    this.local = draft ? mergeAccount(draft.base, draft.local, r.data) : r.data;
    this.o.onData(this.local);
    if (this.dirty) this.schedule(0);
    else { this.clearDraft(); this.o.onStatus('saved'); }
  }

  /** Call with the whole account whenever anything changes. */
  change(data: AccountData): void {
    if (!this.base || this.stopped) return;
    this.local = data;
    if (!this.dirty) return;
    this.writeDraft();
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
    const r = await this.o.api.load();
    if (this.stopped || this.saving) return;
    if (r.kind === 'signed-out') return this.o.onStatus('signed-out');
    if (r.kind === 'ok' && r.revision > this.revision) this.adopt(r.revision, r.data);
  }

  stop(): void { this.stopped = true; clearTimeout(this.timer); }

  private get dirty(): boolean { return !same(this.base, this.local); }

  private schedule(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, ms);
  }

  private adopt(revision: number, remote: AccountData): void {
    this.local = mergeAccount(this.base!, this.local!, remote);
    this.base = remote;
    this.revision = revision;
    if (this.dirty) this.writeDraft();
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
      if (this.dirty) { this.writeDraft(); this.schedule(SAVE_DELAY_MS); }
      else { this.clearDraft(); this.o.onStatus('saved'); }
      return true;
    }
    this.o.onStatus('offline');
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
    this.schedule(this.retryMs);
    return false;
  }

  private get draftKey(): string { return `halo_unsaved_${this.o.key}`; }
  private clearDraft(): void { this.o.storage.removeItem(this.draftKey); }
  private writeDraft(): void {
    // Storage can be full or blocked. The save to the server still goes ahead.
    try { this.o.storage.setItem(this.draftKey, JSON.stringify({ base: this.base, local: this.local })); } catch { /* see above */ }
  }
  private readDraft(): { base: AccountData; local: AccountData } | null {
    try {
      const d = JSON.parse(this.o.storage.getItem(this.draftKey) ?? 'null');
      const valid = (x: AccountData | undefined) => !!x && LISTS.every((l) => Array.isArray(x[l]));
      return d && valid(d.base) && valid(d.local) ? d : null;
    } catch { return null; }
  }
}
