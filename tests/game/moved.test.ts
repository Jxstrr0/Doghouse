// Moving Doghouse saves over (src/game/save/moved.ts): old names on this
// address, and the old address's hand-over, fill only empty places and never
// delete the old copies.

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanLocal,
  cleanSlots,
  MOVED_KEY,
  moveFromOldAddress,
  moveLocalNames,
  OLD_ORIGIN,
  planMove,
} from '../../src/game/save/moved';
import { openSlotStore, type SlotNo, type SlotRecord } from '../../src/game/save/slots';

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
    key: (i) => [...data.keys()][i] ?? null,
  };
}

const rec = (slot: SlotNo, savedAt: number, tag = 'x'): SlotRecord => ({ slot, savedAt, save: { tag } as unknown as SlotRecord['save'] });
const none = new Set<string>();
const noSlots = new Set<SlotNo>();

/** Puts records into an old-style `doghouse` database, as Doghouse's slots.ts made it. */
async function oldDb(idb: IDBFactory, records: SlotRecord[]): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = idb.open('doghouse', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('slots', { keyPath: 'slot' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const tx = db.transaction('slots', 'readwrite');
  for (const r of records) tx.objectStore('slots').put(r);
  await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()));
  db.close();
}

let storage: Storage;
let idb: IDBFactory;
beforeEach(() => {
  storage = fakeStorage();
  idb = new IDBFactory();
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('indexedDB', idb);
});
afterEach(() => vi.unstubAllGlobals());

describe('what comes in', () => {
  it('keeps only old-prefix keys with sane string values', () => {
    const got = cleanLocal({
      'doghouse.tour.v1': '{}',
      'doghouse.slot.2': '{}',
      'kelbo.theme': 'dark',
      'doghouse.': 'empty tail',
      'doghouse.bad key': 'x',
      'doghouse.n': 5,
      'doghouse.huge': 'x'.repeat(1_000_001),
    });
    expect(Object.keys(got).sort()).toEqual(['doghouse.slot.2', 'doghouse.tour.v1']);
    expect(cleanLocal(null)).toEqual({});
  });

  it('keeps only slot records that look like ones, one per slot', () => {
    const got = cleanSlots([rec(1, 5), rec(1, 6), { slot: 4, savedAt: 1, save: {} }, { slot: 2, savedAt: 'x', save: {} }, rec(3, 7), null]);
    expect(got.map((r) => r.slot)).toEqual([1, 3]);
    expect(cleanSlots('nope')).toEqual([]);
  });
});

describe('the plan', () => {
  it('brings everything across as it was when nothing is here yet', () => {
    const plan = planMove({ local: { 'doghouse.tour.v1': '{"a":1}', 'doghouse.slots.v1': '{"active":2}' }, slots: [rec(2, 9), rec(1, 4)] }, none, noSlots, 100);
    expect(plan.local).toEqual({ 'flarestack.tour.v1': '{"a":1}', 'flarestack.slots.v1': '{"active":2}' });
    expect(plan.slots.map((r) => r.slot).sort()).toEqual([1, 2]);
    expect(plan.leftOver).toBe(0);
  });

  it('never overwrites a tour here: old slots fill empty slots, and the old tour being played gets a slot of its own', () => {
    const plan = planMove(
      { local: { 'doghouse.tour.v1': '{"old":true}', 'doghouse.tips.v1': '[1]', 'doghouse.settings.v1': '{}' }, slots: [rec(2, 9, 'old2')] },
      new Set(['flarestack.tour.v1', 'flarestack.settings.v1']),
      new Set<SlotNo>([2]),
      100,
      1,
    );
    // Empty keys are filled, set ones left alone.
    expect(plan.local).toEqual({ 'flarestack.tips.v1': '[1]' });
    // Slot 1 belongs to the tour being played here, slot 2 is taken: both old tours go to slot 3, newest first.
    expect(plan.slots).toEqual([rec(3, 9, 'old2')]);
    expect(plan.leftOver).toBe(1);
  });

  it('puts the old tour being played into a free slot when this phone already has one', () => {
    const plan = planMove({ local: { 'doghouse.tour.v1': '{"old":true}' }, slots: [] }, new Set(['flarestack.tour.v1']), noSlots, 100, 1);
    expect(plan.local).toEqual({});
    expect(plan.slots).toEqual([{ slot: 2, savedAt: 100, save: { old: true } }]);
  });
});

describe('old names on this address', () => {
  it('copies doghouse.* keys and the doghouse database across, and leaves the old ones where they are', async () => {
    storage.setItem('doghouse.tour.v1', '{"v":1}');
    storage.setItem('doghouse.analytics', 'off');
    storage.setItem('someone.else', 'keep');
    await oldDb(idb, [rec(1, 5, 'one'), rec(3, 6, 'three')]);
    const plan = await moveLocalNames(idb, storage);
    expect(plan?.slots.length).toBe(2);
    expect(storage.getItem('flarestack.tour.v1')).toBe('{"v":1}');
    expect(storage.getItem('flarestack.analytics')).toBe('off');
    expect(storage.getItem('doghouse.tour.v1')).toBe('{"v":1}');
    expect(storage.getItem('flarestack.someone.else')).toBeNull();
    // The slot store opens the new database and finds them (readRecord checks each tour, so these test tours read as empty).
    const store = await openSlotStore();
    expect(store.kind).toBe('indexeddb');
  });

  it('does nothing, and makes no old database, when there is nothing old', async () => {
    expect(await moveLocalNames(idb, storage)).toBeNull();
    const names = (await idb.databases()).map((d) => d.name);
    expect(names).not.toContain('doghouse');
  });

  it('runs once: later visits change nothing and never copy the old tour again', async () => {
    storage.setItem('doghouse.tips.v1', '[1]');
    storage.setItem('doghouse.tour.v1', '{"v":1}');
    await moveLocalNames(idb, storage);
    storage.setItem('flarestack.tips.v1', '[1,2]');
    storage.setItem('flarestack.tour.v1', '{"v":9}');
    expect(await moveLocalNames(idb, storage)).toBeNull();
    expect(storage.getItem('flarestack.tips.v1')).toBe('[1,2]');
    expect(storage.getItem('flarestack.tour.v1')).toBe('{"v":9}');
    expect(storage.getItem('flarestack.slot.1')).toBeNull();
  });
});

describe('the old address', () => {
  // A pretend page: just enough of document and window for the hidden frame.
  let listeners: ((e: { origin: string; source: unknown; data: unknown }) => void)[];
  let frames: { src: string; contentWindow: object; remove: () => void }[];
  let answer: unknown;
  function send(data: unknown, origin = OLD_ORIGIN, source?: unknown): void {
    for (const l of [...listeners]) l({ data, origin, source: source ?? frames[0]?.contentWindow });
  }
  beforeEach(() => {
    listeners = [];
    frames = [];
    answer = null;
    vi.stubGlobal('location', { hostname: 'flarestack.longlight.games' });
    vi.stubGlobal('window', {
      addEventListener: (_: string, f: (typeof listeners)[number]) => listeners.push(f),
      removeEventListener: (_: string, f: (typeof listeners)[number]) => (listeners = listeners.filter((x) => x !== f)),
    });
    vi.stubGlobal('document', {
      createElement: () => {
        const frame = { src: '', hidden: false, tabIndex: 0, contentWindow: {}, setAttribute() {}, remove() {} };
        frames.push(frame);
        return frame;
      },
      body: {
        appendChild: (frame: { src: string }) => {
          expect(frame.src).toBe(`${OLD_ORIGIN}/move.html`);
          if (answer !== null) setTimeout(() => send(answer));
        },
      },
    });
  });

  it('is only asked on the live game', async () => {
    vi.stubGlobal('location', { hostname: 'localhost' });
    expect(await moveFromOldAddress(idb, storage)).toBeNull();
    expect(frames.length).toBe(0);
    expect(storage.getItem(MOVED_KEY)).toBeNull();
  });

  it('takes the old saves once, then never asks again', async () => {
    answer = { type: 'longlight-moved', v: 1, ok: true, local: { 'doghouse.tour.v1': '{"v":2}', 'kelbo.theme': 'x' }, slots: [rec(2, 8)] };
    const plan = await moveFromOldAddress(idb, storage);
    expect(plan?.slots.map((r) => r.slot)).toEqual([2]);
    expect(storage.getItem('flarestack.tour.v1')).toBe('{"v":2}');
    expect(storage.getItem('flarestack.kelbo.theme')).toBeNull();
    expect(JSON.parse(storage.getItem(MOVED_KEY) ?? '{}')).toMatchObject({ done: true, slots: 1, leftOver: 0 });
    expect(await moveFromOldAddress(idb, storage)).toBeNull();
    expect(frames.length).toBe(1);
  });

  it('ignores messages from anywhere else, and tries again next visit when there is no answer', async () => {
    vi.useFakeTimers();
    const going = moveFromOldAddress(idb, storage);
    // Look-alikes: the wrong address, or the right address but not our frame.
    send({ type: 'longlight-moved', ok: true, local: { 'doghouse.tour.v1': 'evil' }, slots: [] }, 'https://evil.example');
    send({ type: 'longlight-moved', ok: true, local: { 'doghouse.tour.v1': 'evil' }, slots: [] }, OLD_ORIGIN, {});
    await vi.advanceTimersByTimeAsync(7000);
    expect(await going).toBeNull();
    vi.useRealTimers();
    expect(storage.getItem('flarestack.tour.v1')).toBeNull();
    expect(JSON.parse(storage.getItem(MOVED_KEY) ?? '{}')).toEqual({ tries: 1 });
    expect(listeners.length).toBe(0);
  });

  it('counts a not-ok answer (storage blocked over there) as a try, not as done', async () => {
    answer = { type: 'longlight-moved', v: 1, ok: false, local: {}, slots: [] };
    expect(await moveFromOldAddress(idb, storage)).toBeNull();
    expect(JSON.parse(storage.getItem(MOVED_KEY) ?? '{}')).toEqual({ tries: 1 });
  });

  it('gives up after five tries with no answer', async () => {
    storage.setItem(MOVED_KEY, JSON.stringify({ tries: 5 }));
    expect(await moveFromOldAddress(idb, storage)).toBeNull();
    expect(frames.length).toBe(0);
  });
});
