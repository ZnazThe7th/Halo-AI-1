import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AccountSync, type SyncApi } from '../services/sync';
import { account } from './support/halo';

const c = (id: string) => ({ id, name: id }) as any;
const withClients = (...ids: string[]) => account({ clients: ids.map(c) }) as any;

/** An in-memory server that enforces revisions the way the real API does. */
function server(initial = withClients('a')) {
  const s = {
    revision: 1, data: initial, saves: 0, down: false, failLoad: false, signedOut: false,
    api: {} as SyncApi,
    change(d: any) { s.data = d; s.revision++; },
  };
  s.api = {
    async load(after) {
      if (s.signedOut) return { kind: 'signed-out' };
      if (s.down || s.failLoad) return { kind: 'failed' };
      if (after === s.revision) return { kind: 'unchanged' };
      return { kind: 'ok', revision: s.revision, data: structuredClone(s.data) };
    },
    async save(revision, data) {
      if (s.down) return { kind: 'failed' };
      s.saves++;
      if (revision !== s.revision) return { kind: 'conflict', revision: s.revision, data: structuredClone(s.data) };
      s.change(structuredClone(data));
      return { kind: 'ok', revision: s.revision };
    },
  };
  return s;
}
const storage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const start = (s: ReturnType<typeof server>, store = storage()) => {
  const seen: any[] = []; const statuses: string[] = [];
  const sync = new AccountSync({ api: s.api, storage: store, key: 'me', onData: (d) => seen.push(d), onStatus: (x) => statuses.push(x) });
  return { sync, seen, statuses, store };
};
const names = (d: any) => d.clients.map((x: any) => x.id);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test('a failed load never saves, so blank data cannot replace real data', async () => {
  const s = server(); s.failLoad = true;
  const { sync, statuses } = start(s);
  await sync.load();
  sync.change(account() as any);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(s.saves).toBe(0);
  expect(names(s.data)).toEqual(['a']);
  expect(statuses.at(-1)).toBe('load-failed');
});

test('edits save together, a second after the last one', async () => {
  const s = server(); const { sync } = start(s);
  await sync.load();
  sync.change(withClients('a', 'b'));
  sync.change(withClients('a', 'b', 'c'));
  await vi.advanceTimersByTimeAsync(1100);
  expect(s.saves).toBe(1);
  expect(names(s.data)).toEqual(['a', 'b', 'c']);
});

test('loading data does not trigger a save', async () => {
  const s = server(); const { sync, seen } = start(s);
  await sync.load();
  sync.change(seen[0]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(s.saves).toBe(0);
});

test('a booking made while the owner is editing survives, and the owner sees it', async () => {
  const s = server(); const { sync, seen } = start(s);
  await sync.load();
  s.change(withClients('a', 'online-booking'));
  sync.change(withClients('a', 'typed-by-owner'));
  await vi.advanceTimersByTimeAsync(1100);
  expect(names(s.data)).toEqual(['a', 'online-booking', 'typed-by-owner']);
  expect(names(seen.at(-1))).toEqual(['a', 'online-booking', 'typed-by-owner']);
});

test('refresh brings in bookings without touching unsaved edits', async () => {
  const s = server(); const { sync, seen } = start(s);
  await sync.load();
  s.change(withClients('a', 'online-booking'));
  sync.change(withClients('a', 'draft'));
  await sync.refresh();
  expect(names(seen.at(-1))).toEqual(['a', 'online-booking', 'draft']);
});

test('an edit made during a save is saved next', async () => {
  const s = server(); const { sync } = start(s);
  await sync.load();
  const save = s.api.save;
  s.api.save = async (r, d) => { await new Promise((ok) => setTimeout(ok, 500)); return save(r, d); };
  sync.change(withClients('a', 'b'));
  await vi.advanceTimersByTimeAsync(1200);
  sync.change(withClients('a', 'b', 'c'));
  await vi.advanceTimersByTimeAsync(3000);
  expect(names(s.data)).toEqual(['a', 'b', 'c']);
});

test('offline edits retry by themselves', async () => {
  const s = server(); const { sync, statuses } = start(s);
  await sync.load();
  s.down = true;
  sync.change(withClients('a', 'b'));
  await vi.advanceTimersByTimeAsync(1100);
  expect(statuses.at(-1)).toBe('offline');
  s.down = false;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(names(s.data)).toEqual(['a', 'b']);
  expect(statuses.at(-1)).toBe('saved');
});

test('offline edits survive closing the app', async () => {
  const s = server(); const first = start(s);
  await first.sync.load();
  s.down = true;
  first.sync.change(withClients('a', 'b'));
  await vi.advanceTimersByTimeAsync(1100);
  first.sync.stop();
  s.down = false;
  s.change(withClients('a', 'online-booking'));
  const second = start(s, first.store);
  await second.sync.load();
  await vi.advanceTimersByTimeAsync(1100);
  expect(names(s.data)).toEqual(['a', 'online-booking', 'b']);
});

test('flush saves now and reports whether it worked', async () => {
  const s = server(); const { sync } = start(s);
  await sync.load();
  sync.change(withClients('a', 'b'));
  expect(await sync.flush()).toBe(true);
  expect(names(s.data)).toEqual(['a', 'b']);
  s.down = true;
  sync.change(withClients('a'));
  expect(await sync.flush()).toBe(false);
});

test('an expired session is reported, not saved over', async () => {
  const s = server(); s.signedOut = true;
  const { sync, statuses } = start(s);
  await sync.load();
  expect(statuses.at(-1)).toBe('signed-out');
});

test('without a connection the owner still sees the last schedule, and edits are sent later', async () => {
  const s = server(); const first = start(s);
  await first.sync.load();
  first.sync.stop();

  s.down = true;
  const second = start(s, first.store);
  await second.sync.load();
  expect(names(second.seen.at(-1))).toEqual(['a']);
  expect(second.statuses.at(-1)).toBe('offline');
  second.sync.change(withClients('a', 'added-offline'));
  await vi.advanceTimersByTimeAsync(1100);

  s.down = false;
  s.change(withClients('a', 'online-booking'));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(names(s.data)).toEqual(['a', 'online-booking', 'added-offline']);
});

test('refresh clears the offline status once the connection is back', async () => {
  const s = server(); const { sync, statuses } = start(s);
  await sync.load();
  s.down = true;
  await sync.refresh();
  expect(statuses.at(-1)).toBe('offline');
  s.down = false;
  await sync.refresh();
  expect(statuses.at(-1)).toBe('saved');
});

test('signing out leaves nothing on the device', async () => {
  const s = server(); const { sync, store } = start(s);
  await sync.load();
  expect(store.getItem('halo_copy_me')).toContain('"a"');
  sync.forget();
  expect(store.getItem('halo_copy_me')).toBeNull();
});

test('unsaved work kept by the version before the task clock is not lost', async () => {
  const s = server(account({ clients: [c('a')], timeEntries: [{ id: 'task' }] }) as any);
  const store = storage();
  const old = (ids: string[]) => { const { timeEntries: _new, ...rest } = withClients(...ids); return rest; };
  store.setItem('halo_copy_me', JSON.stringify({ revision: 1, base: old(['a']), local: old(['a', 'offline']) }));
  const { sync } = start(s, store);
  await sync.load();
  await vi.advanceTimersByTimeAsync(1100);
  expect(names(s.data)).toEqual(['a', 'offline']);
  expect(s.data.timeEntries).toEqual([{ id: 'task' }]);
});
