// Moving saves over from Doghouse (the game's name until 18 Dec 2026, Kelbo:
// a Steam name clash). Two moves, both run once at boot before anything
// reads a save, and neither ever deletes the old copies:
//
// 1. On this address: tours and settings kept under the old storage names
//    (localStorage `doghouse.*`, IndexedDB `doghouse`) are copied to the new
//    ones (`flarestack.*`, IndexedDB `flarestack`) wherever the new one is
//    empty. This covers a phone that played Doghouse at this same address
//    (flarestack.longlight.games served the old build for a short while) and
//    a local test build.
// 2. From the old address: browsers keep saves per address, so tours played
//    at doghouse.longlight.games stay there. That address is now a small
//    Cloudflare Worker (Kelbo.Website .github/worker/moved.js) whose
//    /move.html page, opened here in a hidden frame, posts the old saves to
//    this address only. Both addresses are on longlight.games, so the frame
//    sees the real old storage, the way the studio Passport reads stamps.
//
// What comes in is only ever data: strings for localStorage keys under the
// old prefix, and slot records the slot store checks on every read
// (readRecord, then the save migrations). When this phone already has tours
// here, old tours only fill empty slots, so nothing here is overwritten.
// Whatever doesn't fit stays safe at the old address.

import type { SlotNo, SlotRecord } from './slots';

/** The old and new storage names (the studio catalogue lists both). */
export const OLD_PREFIX = 'doghouse.';
export const NEW_PREFIX = 'flarestack.';
export const OLD_DB = 'doghouse';
export const NEW_DB = 'flarestack';
const STORE = 'slots';
const SLOTS: readonly SlotNo[] = [1, 2, 3];

/** Set once the old names on this address have been copied, so that runs once. */
export const LOCAL_MOVED_KEY = 'flarestack.moved.local';
/** Set once the old address has answered, so it's asked only until then. */
export const MOVED_KEY = 'flarestack.moved.v1';
/** The live game, the only address the old one hands saves to. */
export const LIVE_HOST = 'flarestack.longlight.games';
export const OLD_ORIGIN = 'https://doghouse.longlight.games';
const HANDOVER_URL = `${OLD_ORIGIN}/move.html`;
/** How long the first visit waits for the old address, ms (its own database read gives up at 4 s). */
const WAIT_MS = 6000;
/** Tries before giving up on an old address that never answers. */
const MAX_TRIES = 5;
/** A stored value bigger than this isn't one of ours. */
const MAX_VALUE_CHARS = 1_000_000;
const KEY_TAIL = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** The tour being played and its slot (session.ts TOUR_KEY and ACTIVE_SLOT_KEY), named here to keep this file free of the game. */
const TOUR_TAIL = 'tour.v1';
const ACTIVE_TAIL = 'slots.v1';

export const newKey = (oldKey: string): string => NEW_PREFIX + oldKey.slice(OLD_PREFIX.length);

/** Only plain old-prefix keys with string values of a sane size. */
export function cleanLocal(local: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!local || typeof local !== 'object') return out;
  for (const [k, v] of Object.entries(local as Record<string, unknown>)) {
    if (!k.startsWith(OLD_PREFIX) || !KEY_TAIL.test(k.slice(OLD_PREFIX.length))) continue;
    if (typeof v !== 'string' || v.length > MAX_VALUE_CHARS) continue;
    out[k] = v;
  }
  return out;
}

/** Slot records that look like ones (the slot store checks the tour itself when it reads it). */
export function cleanSlots(slots: unknown): SlotRecord[] {
  if (!Array.isArray(slots)) return [];
  const out: SlotRecord[] = [];
  for (const r of slots) {
    if (!r || typeof r !== 'object') continue;
    const { slot, savedAt, save } = r as Partial<SlotRecord>;
    if (!SLOTS.includes(slot as SlotNo) || out.some((o) => o.slot === slot)) continue;
    if (typeof savedAt !== 'number' || !Number.isFinite(savedAt) || !save || typeof save !== 'object') continue;
    out.push({ slot: slot as SlotNo, savedAt, save });
  }
  return out;
}

export interface Plan {
  /** New-name keys to write. */
  local: Record<string, string>;
  /** Slot records to write (each into an empty slot). */
  slots: SlotRecord[];
  /** Old tours with no empty slot to go to: they stay at the old address. */
  leftOver: number;
}

/**
 * What to copy. `haveLocal` is the new keys already set here, `haveSlots`
 * the slots already holding a tour here. With no tour here yet (and
 * `mayReplace`, the one-time move from the old address), everything old
 * comes across as it was, settings included. Otherwise only empty keys are filled, old
 * slots go to empty slots (their own number first), and an old tour being
 * played that can't become the tour here goes into an empty slot too.
 */
export function planMove(
  old: { local: Record<string, string>; slots: SlotRecord[] },
  haveLocal: ReadonlySet<string>,
  haveSlots: ReadonlySet<SlotNo>,
  now: number,
  active: SlotNo = 1,
  mayReplace = true,
): Plan {
  const plan: Plan = { local: {}, slots: [], leftOver: 0 };
  const playing = haveLocal.has(NEW_PREFIX + TOUR_TAIL);
  const fresh = mayReplace && haveSlots.size === 0 && !playing;
  for (const [k, v] of Object.entries(old.local)) {
    const nk = newKey(k);
    if (fresh || !haveLocal.has(nk)) plan.local[nk] = v;
  }
  // A tour being played here owns its slot even before it's first written there.
  const free = SLOTS.filter((s) => !haveSlots.has(s) && !(playing && s === active));
  const take = (want: SlotNo): SlotNo | null => {
    const at = free.includes(want) ? want : free[0];
    if (at === undefined) return null;
    free.splice(free.indexOf(at), 1);
    return at;
  };
  // Newest first, so a full set of slots keeps the most recent old tours.
  for (const r of [...old.slots].sort((a, b) => b.savedAt - a.savedAt)) {
    const at = take(r.slot);
    if (at === null) plan.leftOver++;
    else plan.slots.push({ ...r, slot: at });
  }
  // The old tour being played, when it can't simply become the tour here.
  const oldTour = old.local[OLD_PREFIX + TOUR_TAIL];
  if (oldTour !== undefined && !(NEW_PREFIX + TOUR_TAIL in plan.local)) {
    try {
      const save = JSON.parse(oldTour) as SlotRecord['save'];
      const at = save && typeof save === 'object' ? take(1) : null;
      if (at === null) plan.leftOver++;
      else plan.slots.push({ slot: at, savedAt: now, save });
    } catch {
      // Not readable: it stays at the old address with everything else.
    }
  }
  return plan;
}

// --- storage -------------------------------------------------------------------

function keysWith(storage: Storage, prefix: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.startsWith(prefix)) out.push(k);
  }
  return out;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** The old database's slot records, without making the database if there is none. */
async function readOldDb(idb: IDBFactory): Promise<unknown[]> {
  const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const req = idb.open(OLD_DB);
    let none = false;
    req.onupgradeneeded = () => {
      none = true;
      req.transaction?.abort();
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = (e) => {
      e.preventDefault();
      if (none) resolve(null);
      else reject(req.error);
    };
  });
  if (!db) return [];
  try {
    if (!db.objectStoreNames.contains(STORE)) return [];
    return await done(db.transaction(STORE).objectStore(STORE).getAll());
  } finally {
    db.close();
  }
}

/** Opens the new database the same way slots.ts does (version 1, one store keyed by slot). */
function openNewDb(idb: IDBFactory): Promise<IDBDatabase> {
  const req = idb.open(NEW_DB, 1);
  req.onupgradeneeded = () => {
    if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'slot' });
  };
  return done(req);
}

/** Which slots hold something, here, in IndexedDB or the localStorage fallback. */
async function slotsHere(idb: IDBFactory | null, storage: Storage): Promise<Set<SlotNo>> {
  const have = new Set<SlotNo>();
  for (const s of SLOTS) if (storage.getItem(`${NEW_PREFIX}slot.${s}`) !== null) have.add(s);
  if (idb) {
    const db = await openNewDb(idb);
    try {
      const keys = await done(db.transaction(STORE).objectStore(STORE).getAllKeys());
      for (const k of keys) if (SLOTS.includes(k as SlotNo)) have.add(k as SlotNo);
    } finally {
      db.close();
    }
  }
  return have;
}

/** Writes the plan. Slots go to IndexedDB when it opens, else to the localStorage fallback. */
async function apply(plan: Plan, idb: IDBFactory | null, storage: Storage): Promise<void> {
  for (const [k, v] of Object.entries(plan.local)) {
    try {
      storage.setItem(k, v);
    } catch {
      // Storage full: that one stays at the old address.
    }
  }
  if (!plan.slots.length) return;
  if (idb) {
    try {
      const db = await openNewDb(idb);
      try {
        const tx = db.transaction(STORE, 'readwrite');
        for (const r of plan.slots) tx.objectStore(STORE).put(r);
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        return;
      } finally {
        db.close();
      }
    } catch {
      // Fall through to localStorage, as slots.ts does.
    }
  }
  for (const r of plan.slots) {
    try {
      storage.setItem(`${NEW_PREFIX}slot.${r.slot}`, JSON.stringify(r));
    } catch {
      // As above.
    }
  }
}

async function moveIn(old: { local: Record<string, string>; slots: SlotRecord[] }, idb: IDBFactory | null, storage: Storage, mayReplace: boolean): Promise<Plan> {
  const haveLocal = new Set(keysWith(storage, NEW_PREFIX));
  const haveSlots = await slotsHere(idb, storage);
  let active: SlotNo = 1;
  try {
    const a = (JSON.parse(storage.getItem(NEW_PREFIX + ACTIVE_TAIL) ?? 'null') as { active?: unknown } | null)?.active;
    if (SLOTS.includes(a as SlotNo)) active = a as SlotNo;
  } catch {
    // No slot chosen yet: slot 1, as session.ts reads it.
  }
  const plan = planMove(old, haveLocal, haveSlots, Date.now(), active, mayReplace);
  await apply(plan, idb, storage);
  return plan;
}

/** Move 1: old names on this same address, once (and only into empty places). */
export async function moveLocalNames(idb: IDBFactory | null, storage: Storage): Promise<Plan | null> {
  if (storage.getItem(LOCAL_MOVED_KEY) !== null) return null;
  const local: Record<string, string> = {};
  for (const k of keysWith(storage, OLD_PREFIX)) local[k] = storage.getItem(k) ?? '';
  let slots: SlotRecord[] = [];
  if (idb) {
    try {
      slots = cleanSlots(await readOldDb(idb));
    } catch {
      // An old database that won't open: nothing to move from it.
    }
  }
  const clean = cleanLocal(local);
  if (!Object.keys(clean).length && !slots.length) return null;
  const plan = await moveIn({ local: clean, slots }, idb, storage, false);
  storage.setItem(LOCAL_MOVED_KEY, JSON.stringify({ at: Date.now(), slots: plan.slots.length, leftOver: plan.leftOver }));
  return plan;
}

interface MovedNote {
  done?: boolean;
  tries?: number;
  at?: number;
  slots?: number;
  leftOver?: number;
}

function readNote(storage: Storage): MovedNote {
  try {
    const v: unknown = JSON.parse(storage.getItem(MOVED_KEY) ?? '{}');
    return v && typeof v === 'object' ? (v as MovedNote) : {};
  } catch {
    return {};
  }
}

/** Opens the old address's hand-over page in a hidden frame and waits for its one message. */
function askOldAddress(): Promise<{ ok: boolean; local: unknown; slots: unknown } | null> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.src = HANDOVER_URL;
    const finish = (answer: { ok: boolean; local: unknown; slots: unknown } | null): void => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      frame.remove();
      resolve(answer);
    };
    const onMessage = (e: MessageEvent): void => {
      if (e.origin !== OLD_ORIGIN || e.source !== frame.contentWindow) return;
      const d = e.data as { type?: unknown; ok?: unknown; local?: unknown; slots?: unknown } | null;
      if (!d || d.type !== 'longlight-moved') return;
      finish({ ok: d.ok === true, local: d.local, slots: d.slots });
    };
    const timer = setTimeout(() => finish(null), WAIT_MS);
    window.addEventListener('message', onMessage);
    document.body.appendChild(frame);
  });
}

/** Move 2: saves kept at the old address, asked for on the live game until it has answered. */
export async function moveFromOldAddress(idb: IDBFactory | null, storage: Storage): Promise<Plan | null> {
  if (location.hostname !== LIVE_HOST) return null;
  const note = readNote(storage);
  if (note.done || (note.tries ?? 0) >= MAX_TRIES) return null;
  const answer = await askOldAddress();
  if (!answer || !answer.ok) {
    storage.setItem(MOVED_KEY, JSON.stringify({ ...note, tries: (note.tries ?? 0) + 1 }));
    return null;
  }
  const plan = await moveIn({ local: cleanLocal(answer.local), slots: cleanSlots(answer.slots) }, idb, storage, true);
  // The note itself is new-name data the old address never had, so it's written last.
  storage.setItem(MOVED_KEY, JSON.stringify({ done: true, at: Date.now(), slots: plan.slots.length, leftOver: plan.leftOver }));
  return plan;
}

/** Both moves, never throwing: a failed move leaves the old saves where they are. */
export async function moveSavesIn(): Promise<void> {
  let storage: Storage;
  try {
    storage = localStorage;
    if (!storage) return;
  } catch {
    return;
  }
  const idb = typeof indexedDB !== 'undefined' ? indexedDB : null;
  try {
    await moveLocalNames(idb, storage);
  } catch (err) {
    console.warn('Flare Stack: old Doghouse saves on this address could not be copied', err);
  }
  try {
    await moveFromOldAddress(idb, storage);
  } catch (err) {
    console.warn('Flare Stack: the old Doghouse address could not hand its saves over', err);
  }
}
