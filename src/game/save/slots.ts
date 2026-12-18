// Three save slots, each holding one tour, kept in IndexedDB (database
// `flarestack`, store `slots`). Where IndexedDB can't open (some private
// modes), the slots fall back to localStorage keys `flarestack.slot.<n>`.
//
// The tour being played also lives in localStorage (`flarestack.tour.v1`,
// session.ts), written straight away on every autosave and when the page is
// hidden: localStorage finishes before the page closes, IndexedDB may not.
// This file keeps the slot copy of each tour, written at the moments that
// matter (each connection, each lamp change, pausing, hiding), and the other
// two tours while they wait.
//
// Nothing here throws to callers: a failed read is an empty slot, a failed
// write returns false and the next autosave tries again.

import { migrate, type SaveData } from './migrations';

export const SLOT_NUMBERS = [1, 2, 3] as const;
export type SlotNo = (typeof SLOT_NUMBERS)[number];

export interface SlotRecord {
  slot: SlotNo;
  /** When it was written, ms since 1970 (only used to say "3 min ago"). */
  savedAt: number;
  save: SaveData;
}

export interface SlotStore {
  /** 'indexeddb'; 'local' when IndexedDB wouldn't open; 'none' when nothing can be stored. */
  readonly kind: 'indexeddb' | 'local' | 'none';
  get(slot: SlotNo): Promise<SlotRecord | null>;
  /** Writes a slot; a newer write to the same slot replaces one still waiting. */
  put(record: SlotRecord): Promise<boolean>;
  /** Every slot that holds a tour, in slot order. */
  list(): Promise<SlotRecord[]>;
}

export function isSlotNo(value: unknown): value is SlotNo {
  return SLOT_NUMBERS.includes(value as SlotNo);
}

/** A stored record checked and brought up to the current save version, or null if it can't load. */
export function readRecord(raw: unknown, slot: SlotNo): SlotRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SlotRecord>;
  if (r.slot !== slot || typeof r.savedAt !== 'number') return null;
  try {
    return { slot, savedAt: r.savedAt, save: migrate(r.save) };
  } catch (err) {
    console.warn(`Flare Stack: slot ${slot} can't be loaded`, err);
    return null;
  }
}

// --- IndexedDB -------------------------------------------------------------------

const DB_NAME = 'flarestack';
const DB_VERSION = 1;
const STORE = 'slots';

/** An IndexedDB request as a promise. */
function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openDb(idb: IDBFactory): Promise<IDBDatabase> {
  const request = idb.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    // Version 1: one store, keyed by slot number. A later version adds
    // stores here, never renames this one.
    if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'slot' });
  };
  return done(request).then((db) => {
    // Another tab upgrading the database: let go so it can.
    db.onversionchange = () => db.close();
    return db;
  });
}

function indexedDbStore(db: IDBDatabase): SlotStore {
  const waiting = new Map<SlotNo, { record: SlotRecord; resolve: ((ok: boolean) => void)[] }>();
  let writing: Promise<void> = Promise.resolve();

  async function writeOne(slot: SlotNo): Promise<void> {
    const job = waiting.get(slot);
    if (!job) return;
    waiting.delete(slot);
    let ok = true;
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(job.record);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch (err) {
      console.warn(`Flare Stack: saving slot ${slot} failed`, err);
      ok = false;
    }
    for (const resolve of job.resolve) resolve(ok);
  }

  async function get(slot: SlotNo): Promise<SlotRecord | null> {
    try {
      return readRecord(await done(db.transaction(STORE).objectStore(STORE).get(slot)), slot);
    } catch (err) {
      console.warn(`Flare Stack: reading slot ${slot} failed`, err);
      return null;
    }
  }

  return {
    kind: 'indexeddb',
    get,
    put(record) {
      return new Promise((resolve) => {
        const job = waiting.get(record.slot);
        if (job) {
          // Still waiting: the newer tour replaces it, and both callers hear the outcome.
          job.record = record;
          job.resolve.push(resolve);
          return;
        }
        waiting.set(record.slot, { record, resolve: [resolve] });
        writing = writing.then(() => writeOne(record.slot));
      });
    },
    async list() {
      await writing;
      return listFrom(get);
    },
  };
}

// --- localStorage fallback ---------------------------------------------------------

const localKey = (slot: SlotNo): string => `flarestack.slot.${slot}`;

export function localSlotStore(storage: Storage): SlotStore {
  const get = (slot: SlotNo): Promise<SlotRecord | null> => {
    try {
      const text = storage.getItem(localKey(slot));
      return Promise.resolve(text ? readRecord(JSON.parse(text), slot) : null);
    } catch {
      return Promise.resolve(null);
    }
  };
  return {
    kind: 'local',
    get,
    put(record) {
      try {
        storage.setItem(localKey(record.slot), JSON.stringify(record));
        return Promise.resolve(true);
      } catch {
        return Promise.resolve(false);
      }
    },
    list: () => listFrom(get),
  };
}

async function listFrom(get: (slot: SlotNo) => Promise<SlotRecord | null>): Promise<SlotRecord[]> {
  const found = await Promise.all(SLOT_NUMBERS.map(get));
  return found.filter((r): r is SlotRecord => r !== null);
}

/** A store that keeps nothing: no IndexedDB and no localStorage either (the slots hide). */
const NOWHERE: SlotStore = {
  kind: 'none',
  get: () => Promise.resolve(null),
  put: () => Promise.resolve(false),
  list: () => Promise.resolve([]),
};

/** Opens the slots: IndexedDB if it will open, else localStorage, else nothing. Never throws. */
export async function openSlotStore(): Promise<SlotStore> {
  try {
    if (typeof indexedDB !== 'undefined') return indexedDbStore(await openDb(indexedDB));
  } catch (err) {
    console.warn('Flare Stack: IndexedDB would not open; slots use localStorage', err);
  }
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localSlotStore(localStorage);
  } catch {
    // Storage is blocked entirely.
  }
  return NOWHERE;
}

// --- Switching slots ----------------------------------------------------------------

/**
 * Moves play from one slot to another: the tour being played is written to
 * its own slot first, then the other slot's tour comes back (null for an
 * empty slot, meaning start a new tour there). If the current tour can't be
 * written, the switch is refused (ok false) so nothing is lost.
 */
export async function switchSlot(
  store: SlotStore,
  current: { slot: SlotNo; save: SaveData },
  target: SlotNo,
  now: number,
): Promise<{ ok: boolean; save: SaveData | null }> {
  const kept = await store.put({ slot: current.slot, savedAt: now, save: current.save });
  if (!kept) return { ok: false, save: null };
  const record = await store.get(target);
  return { ok: true, save: record?.save ?? null };
}
