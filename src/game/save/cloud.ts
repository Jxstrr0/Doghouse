// Adapted from Hull-Down src/persist/cloud.ts (17 Dec 2026)
//
// Cloud backup: a copy of every save slot kept online, so the career and the
// tours survive a lost phone or a cleared browser. Off until the player
// switches it on (Kelbo, 8 December 2026: free cloud saves in every game).
//
// Server: Longlight's cloud saves Worker at saves.longlight.games (source and
// tests in Jxstrr0/Kelbo.Website, .github/worker/saves.js).
// PUT /v1/flarestack/<cloud code> with { savedAt, code }; GET the same address
// brings it back. The Worker only checks the copy looks like a Flare Stack code
// (it starts FLR1:, or DOG1: from before the rename, and uses safe letters): the game runs every slot in it
// through its own save checks (decodeSaveCode) before using it.
//
// The copy is the slots' save codes, each followed by its slot number, all
// joined with "$" (cloudCopy): "FLR1:...$1$FLR1:...$3". The same tours a
// backup file holds, in letters the Worker accepts.
//
// The cloud code: 16 letters and numbers made on this phone (about 79 bits,
// so nobody can guess one). It is the only key to the copy, so it lives in its
// own storage key on this phone only (flarestack.cloud): never in a save, a
// save code, a backup file or a request body (the Worker files copies under a
// hash). Every storage call is wrapped: private windows and full storage
// never stop the game.

import { t } from '../../data/strings';
import { startsLikeCode } from './code';
import { isSlotNo, type SlotNo } from './slots';

/**
 * True once the saves Worker takes this game's copies (Kelbo.Website's
 * saves.js lists it and Kelbo has uploaded it to Cloudflare; done 17 Dec
 * 2026 as `doghouse`, and as `flarestack`, filed under the same rows, on
 * 18 Dec 2026). False keeps the Cloud backup group off the pause card.
 */
export const CLOUD_LIVE = true;

/** The Worker's address for Flare Stack's copies, Doghouse's included (also in vite.config.ts's page policy). */
export const CLOUD_URL = 'https://saves.longlight.games/v1/flarestack/';
/** This phone's cloud settings. */
export const CLOUD_KEY = 'flarestack.cloud';

const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0, 1, I, L or O to misread
const KEEPALIVE_MAX = 60_000; // a keepalive request may carry about 64 KB at most
const MAX_TIME = 8.64e15;
const QUIET_MS = 15_000; // quiet time before a copy goes up
const RETRY_MS = 60_000;

// ------------------------------------------------------------ the copy

/** The slots' codes as one cloud copy: "FLR1:...$1$FLR1:...$2". */
export function cloudCopy(codes: { slot: SlotNo; code: string }[]): string {
  return codes.map(({ slot, code }) => `${code}$${slot}`).join('$');
}

/** The slot codes in a cloud copy, not yet checked (decodeSaveCode does that). */
export function readCloudCopy(text: string): { slot: SlotNo; code: string }[] {
  const parts = typeof text === 'string' ? text.split('$') : [];
  const out: { slot: SlotNo; code: string }[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const code = parts[i] as string;
    const slot = Number(parts[i + 1]);
    if (startsLikeCode(code) && isSlotNo(slot) && !out.some((o) => o.slot === slot)) out.push({ slot, code });
  }
  return out;
}

// ------------------------------------------------------------ cloud codes

export function cleanCloudCode(text: unknown): string | null {
  // Text only: String() on an object with a bent toString could throw.
  const c = (typeof text === 'string' ? text : '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  return c.length === 16 && [...c].every((ch) => ABC.includes(ch)) ? c : null;
}

/** "K7QF2MXP9WCDHT4R" -> "K7QF-2MXP-9WCD-HT4R" */
export const showCloudCode = (code: string): string => code.replace(/(.{4})(?=.)/g, '$1-');

export function newCloudCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  let out = '';
  while (out.length < 16) {
    for (const b of random(24)) if (b < 248 && out.length < 16) out += ABC[b % 31]; // 248 = 8 x 31: every letter equally likely
  }
  return out;
}

/** cyrb128: spots a change, nothing more (the Worker checks every copy on its own). */
export function fingerprint(str: string): string {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

// ------------------------------------------------------------ settings

export interface CloudState {
  code: string | null;
  on: boolean;
  /** When the last copy went up, ms. */
  last: number;
  /** Fingerprint of the last copy sent, so an unchanged copy isn't sent again. */
  fp: string;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TIME;

/** This phone's cloud settings from storage text; anything odd reads as "off, no code". */
export function readCloudState(raw: string | null): CloudState {
  let o: unknown;
  try {
    o = JSON.parse(raw ?? 'null');
  } catch {
    o = null;
  }
  const r = (o && typeof o === 'object' && !Array.isArray(o) ? o : {}) as Record<string, unknown>;
  return {
    code: cleanCloudCode(r.code),
    on: r.on === true,
    last: num(r.last) ? r.last : 0,
    fp: typeof r.fp === 'string' ? r.fp.replace(/[^0-9a-f]/g, '').slice(0, 32) : '',
  };
}

/** "just now", "5 min ago", "3 h ago", or a date. */
export function cloudAgo(at: number, now: number): string {
  const m = Math.round((now - at) / 60000);
  if (m < 1) return t('cloud.when.now');
  if (m < 60) return t('cloud.when.min', { n: m });
  if (m < 24 * 60) return t('cloud.when.hours', { n: Math.round(m / 60) });
  return t('cloud.when.date', { date: new Date(at).toLocaleDateString('en-CA') });
}

export type CloudFind = { ok: true; copy: string; savedAt: number } | { ok: false; reason: string };

export interface CloudOptions {
  /** Every slot's code as one copy, or null when there is nothing worth keeping. */
  copy: () => Promise<string | null>;
  /** True while a tour is running: the copy waits for a pause (it goes as the page hides too). */
  busy: () => boolean;
  /** Told after every change of state, so an open pause card can redraw. */
  changed?: () => void;
}

/** One phone's cloud backup: the switch, the cloud code, and sending the copy. */
export class Cloud {
  private s: CloudState | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending = false;
  private dirty = false;
  private force = false;
  /** '', 'offline', 'failed' or 'big' */
  error: '' | 'offline' | 'failed' | 'big' = '';

  constructor(private readonly o: CloudOptions) {
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        if (this.dirty) void this.send(true);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.dirty) void this.send(true);
      });
      window.addEventListener('online', () => {
        if (this.dirty) void this.send(false);
      });
    }
  }

  get state(): CloudState {
    if (!this.s) {
      let raw: string | null;
      try {
        raw = localStorage.getItem(CLOUD_KEY);
      } catch {
        raw = null;
      }
      this.s = readCloudState(raw);
    }
    return this.s;
  }

  private store(): void {
    try {
      localStorage.setItem(CLOUD_KEY, JSON.stringify(this.state));
    } catch {
      // Storage full or blocked: the switch still works for this visit.
    }
  }

  private tell(): void {
    try {
      this.o.changed?.();
    } catch {
      // A screen that can't redraw never stops a backup.
    }
  }

  /** The game just saved: a copy goes up once the tour is paused or the page hides. */
  soon(): void {
    if (!this.state.on) return;
    this.dirty = true;
    if (this.timer === undefined) this.timer = setTimeout(() => void this.send(false), QUIET_MS);
  }

  setOn(on: boolean): void {
    this.state.on = on;
    this.error = '';
    this.store();
    if (on) {
      this.dirty = true;
      void this.send(false);
    }
    this.tell();
  }

  /** "Back up now": send even an unchanged copy. */
  now(): void {
    this.force = true;
    this.dirty = true;
    void this.send(false);
  }

  async send(leaving: boolean): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const c = this.state;
    if (!c.on || (!this.dirty && !this.force)) return;
    const busy = this.o.busy();
    if (!leaving && (this.sending || (busy && !this.force))) {
      this.timer = setTimeout(() => void this.send(false), QUIET_MS);
      return;
    }
    let copy: string | null;
    try {
      copy = await this.o.copy();
    } catch {
      copy = null;
    }
    if (!copy) {
      this.dirty = false;
      return;
    }
    const fp = fingerprint(copy);
    if (fp === c.fp && !this.force) {
      this.dirty = false;
      return;
    }
    if (leaving && copy.length > KEEPALIVE_MAX) return; // too big to go as the page closes: it goes next time
    if (!c.code) {
      c.code = newCloudCode();
      this.store();
    }
    this.dirty = false;
    this.sending = true;
    const was = this.force;
    this.force = false;
    try {
      const r = await fetch(CLOUD_URL + c.code, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ savedAt: Date.now(), code: copy }),
        keepalive: leaving,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (r.status === 413) this.error = 'big';
      else if (!r.ok) throw new Error(`cloud ${r.status}`);
      else {
        c.last = Date.now();
        c.fp = fp;
        this.error = '';
        this.store();
      }
    } catch {
      this.dirty = true;
      this.force = was;
      this.error = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'failed';
      if (!leaving) this.timer = setTimeout(() => void this.send(false), RETRY_MS);
    } finally {
      this.sending = false;
      this.tell();
    }
  }

  /** Fetch the copy filed under a typed cloud code. It is someone else's data until the save checks pass. */
  async find(text: string): Promise<CloudFind> {
    const code = cleanCloudCode(text);
    if (!code) return { ok: false, reason: t('cloud.badCode') };
    try {
      const r = await fetch(CLOUD_URL + code, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.status === 404) return { ok: false, reason: t('cloud.notFound') };
      if (!r.ok) throw new Error(`cloud ${r.status}`);
      const data: unknown = await r.json();
      const d = (data && typeof data === 'object' && !Array.isArray(data) ? data : {}) as Record<string, unknown>;
      if (typeof d.code !== 'string' || !d.code) return { ok: false, reason: t('cloud.unreadable') };
      return { ok: true, copy: d.code, savedAt: num(d.savedAt) ? Math.min(d.savedAt, Date.now()) : Date.now() };
    } catch {
      return { ok: false, reason: t(typeof navigator !== 'undefined' && navigator.onLine === false ? 'cloud.findOffline' : 'cloud.noAnswer') };
    }
  }

  /** After a cloud copy has been checked and restored: this phone backs up to that code from now on. */
  adopt(text: string, savedAt: number, copy: string): void {
    const code = cleanCloudCode(text);
    if (!code) return;
    // The slots on this phone are now the copy in the cloud: nothing to send until they change.
    this.s = { code, on: true, last: savedAt, fp: fingerprint(copy) };
    this.dirty = false;
    this.error = '';
    this.store();
    this.tell();
  }

  /** The line under the heading: off, on, backed up when, or what went wrong. */
  status(now: number): string {
    const c = this.state;
    if (!c.on) return t(c.code ? 'cloud.status.offWithCode' : 'cloud.status.off');
    if (this.error === 'offline') return t('cloud.status.offline');
    if (this.error === 'big') return t('cloud.status.big');
    if (this.error) return t('cloud.status.failed');
    return c.last ? t('cloud.status.done', { when: cloudAgo(c.last, now) }) : t('cloud.status.soon');
  }
}
