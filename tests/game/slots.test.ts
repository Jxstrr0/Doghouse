// Save slots: three tours kept in IndexedDB (fake-indexeddb here), a
// localStorage fallback, switching that never loses the tour being played,
// and the active slot under a flarestack.* key.

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localSlotStore, openSlotStore, readRecord, switchSlot, type SlotStore } from '../../src/game/save/slots';
import { activeSlot, newTour, setActiveSlot, toSave } from '../../src/game/session';
import { CURRENT_VERSION } from '../../src/game/save/migrations';
import { forgetSavedWells } from '../../src/sim/data';
import { step } from '../../src/sim/tour';
import { agoText } from '../../src/ui/slots';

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

/** A tour some way in, as a save. */
function playedSave(seconds: number) {
  const session = newTour();
  for (let i = 0; i < seconds; i++) step(session.tour, { wobKlb: 30, rpm: 150, gpm: 800, mudTargetPpg: 9.5, chokeOpen: 0 }, 1);
  return structuredClone(toSave(session));
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('localStorage', fakeStorage());
});
afterEach(() => {
  vi.unstubAllGlobals();
  forgetSavedWells();
});

describe('the slot store', () => {
  it('opens IndexedDB and keeps three tours', async () => {
    const store = await openSlotStore();
    expect(store.kind).toBe('indexeddb');
    const a = playedSave(300);
    const b = playedSave(600);
    expect(await store.put({ slot: 1, savedAt: 1000, save: a })).toBe(true);
    expect(await store.put({ slot: 3, savedAt: 2000, save: b })).toBe(true);
    const list = await store.list();
    expect(list.map((r) => r.slot)).toEqual([1, 3]);
    expect(list[1]?.save.tour).toEqual(b.tour);
    expect(await store.get(2)).toBeNull();
  });

  it('keeps the newest of several quick writes to one slot', async () => {
    const store = await openSlotStore();
    const writes = [100, 200, 300].map((s) => store.put({ slot: 2, savedAt: s, save: playedSave(s) }));
    expect(await Promise.all(writes)).toEqual([true, true, true]);
    expect((await store.get(2))?.savedAt).toBe(300);
  });

  it('falls back to localStorage under flarestack.* when IndexedDB will not open', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    const store = await openSlotStore();
    expect(store.kind).toBe('local');
    await store.put({ slot: 2, savedAt: 5, save: playedSave(60) });
    expect((await store.get(2))?.save.tour.seconds).toBe(60);
    expect(storage.key(0)).toBe('flarestack.slot.2');
  });

  it('keeps nothing, and says so, with no storage at all', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', undefined);
    const store = await openSlotStore();
    expect(store.kind).toBe('none');
    expect(await store.put({ slot: 1, savedAt: 1, save: playedSave(1) })).toBe(false);
  });

  it('treats a damaged or future slot as empty rather than breaking', () => {
    expect(readRecord(null, 1)).toBeNull();
    expect(readRecord({ slot: 2, savedAt: 1, save: playedSave(1) }, 1)).toBeNull();
    expect(readRecord({ slot: 1, savedAt: 1, save: { version: CURRENT_VERSION + 1 } }, 1)).toBeNull();
    expect(readRecord({ slot: 1, savedAt: 1, save: { junk: true } }, 1)).toBeNull();
  });
});

describe('switching slots', () => {
  it('saves the tour being played first, then opens the other', async () => {
    const store = await openSlotStore();
    const one = playedSave(300);
    const two = playedSave(900);
    await store.put({ slot: 2, savedAt: 1, save: two });
    const result = await switchSlot(store, { slot: 1, save: one }, 2, 50);
    expect(result.ok).toBe(true);
    expect(result.save?.tour).toEqual(two.tour);
    expect((await store.get(1))?.save.tour).toEqual(one.tour);
    // And back again: nothing lost either way.
    const back = await switchSlot(store, { slot: 2, save: result.save! }, 1, 60);
    expect(back.save?.tour).toEqual(one.tour);
  });

  it('opens an empty slot as nothing (a new tour starts there)', async () => {
    const store = await openSlotStore();
    const result = await switchSlot(store, { slot: 1, save: playedSave(10) }, 3, 1);
    expect(result).toEqual({ ok: true, save: null });
  });

  it("refuses to move if the tour being played can't be saved", async () => {
    const failing: SlotStore = { ...localSlotStore(fakeStorage()), put: () => Promise.resolve(false) };
    const result = await switchSlot(failing, { slot: 1, save: playedSave(10) }, 2, 1);
    expect(result.ok).toBe(false);
  });
});

describe('the active slot', () => {
  it('is slot 1 for a save from before slots, and remembered under flarestack.*', () => {
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    expect(activeSlot()).toBe(1);
    setActiveSlot(3);
    expect(activeSlot()).toBe(3);
    expect(storage.key(0)?.startsWith('flarestack.')).toBe(true);
    storage.setItem(storage.key(0)!, '{"active":7}');
    expect(activeSlot()).toBe(1);
  });
});

describe('how long ago', () => {
  it('reads like a person would say it', () => {
    expect(agoText(20_000)).toBe('saved just now');
    expect(agoText(12 * 60_000)).toBe('saved 12 min ago');
    expect(agoText(3 * 3_600_000)).toBe('saved 3 hr ago');
    expect(agoText(50 * 3_600_000)).toBe('saved 2 days ago');
  });
});
