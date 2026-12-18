// Adapted from Lombard src/game/save/code.ts (17 Dec 2026)
//
// The save code: "FLR1:" + base64url(deflate(JSON)) + "." + checksum.
//
//   FLR1:<payload>.<checksum>
//
// - payload: base64url (no padding) of the raw deflate of the save's JSON.
// - checksum: FNV-1a (32 bit) of "FLR1:" + payload, base36, 7 characters.
//   A cut-off or edited paste fails the checksum instead of loading garbage.
// - Codes made while the game was called Doghouse (until 18 Dec 2026) start
//   "DOG1:" instead, with the checksum over "DOG1:" + payload. They load the
//   same way; new codes are always FLR1:.
//
// Decoding forgives what chat and notes apps do to pasted text (spaces, line
// breaks, smart dashes, quotes or words around the code) but is strict about
// what's inside: anything that doesn't check out throws SaveCodeError with a
// message from the string table that is safe to show the player.
//
// A player's save code is their own data: it is decoded here, on the phone,
// and never sent anywhere.

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { t, type StringKey } from '../../data/strings';
import saveTuning from '../../data/tuning/save.json';
import { migrate, SaveFormatError, type SaveData } from './migrations';

export const SAVE_CODE_PREFIX = 'FLR1:';
/** Starts of older codes that still load: Doghouse's, from before the rename. */
export const OLD_CODE_PREFIXES: readonly string[] = ['DOG1:'];
const ALL_PREFIXES = [SAVE_CODE_PREFIX, ...OLD_CODE_PREFIXES];

/**
 * Where a code starts in some text, and with which prefix (the first one in
 * the text wins; case doesn't matter), or null if there's none.
 */
export function findCode(text: string): { at: number; prefix: string } | null {
  const upper = text.toUpperCase();
  let best: { at: number; prefix: string } | null = null;
  for (const prefix of ALL_PREFIXES) {
    const at = upper.indexOf(prefix);
    if (at >= 0 && (!best || at < best.at)) best = { at, prefix };
  }
  return best;
}

/** True if this text starts with a save code prefix, new or old. */
export const startsLikeCode = (text: string): boolean => findCode(text)?.at === 0;
const CHECKSUM_LEN = 7;

/** A code that can't be loaded. `message` is player-facing, from the string table. */
export class SaveCodeError extends Error {
  constructor(key: StringKey, options?: { cause?: unknown }) {
    super(t(key), options);
    this.name = 'SaveCodeError';
  }
}

// --- base64url (by hand: works the same in Node and browsers) ----------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_INDEX: Record<string, number> = Object.fromEntries([...B64].map((c, i) => [c, i]));

export function toBase64Url(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out.push(B64.charAt((n >> 18) & 63), B64.charAt((n >> 12) & 63));
    if (i + 1 < bytes.length) out.push(B64.charAt((n >> 6) & 63));
    if (i + 2 < bytes.length) out.push(B64.charAt(n & 63));
  }
  return out.join('');
}

/** Throws on characters outside the base64url alphabet or an impossible length. */
export function fromBase64Url(text: string): Uint8Array {
  if (text.length % 4 === 1) throw new Error('bad length');
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    let n = 0;
    const chunk = Math.min(4, text.length - i);
    for (let j = 0; j < 4; j++) {
      const v = j < chunk ? B64_INDEX[text.charAt(i + j)] : 0;
      if (v === undefined) throw new Error('bad character');
      n = (n << 6) | v;
    }
    out[o++] = (n >> 16) & 255;
    if (chunk > 2) out[o++] = (n >> 8) & 255;
    if (chunk > 3) out[o++] = n & 255;
  }
  return out;
}

// --- checksum -----------------------------------------------------------------

/** FNV-1a 32-bit over the (ASCII) text, base36, zero-padded to 7 characters. */
export function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).padStart(CHECKSUM_LEN, '0');
}

// --- encode -------------------------------------------------------------------

export function encodeSaveCode(save: SaveData): string {
  const packed = deflateSync(strToU8(JSON.stringify(save)), { level: 9, mem: 12 });
  const payload = toBase64Url(packed);
  return `${SAVE_CODE_PREFIX}${payload}.${checksum(SAVE_CODE_PREFIX + payload)}`;
}

// --- decode -------------------------------------------------------------------

/** Undoes what messaging and notes apps do to a pasted code. */
function sanitize(input: string): string {
  return input
    .replace(/[\s\u200B-\u200D\u2060\uFEFF]+/g, '') // spaces, line breaks, zero-width characters
    .replace(/[\u2010-\u2015\u2212]/g, '-'); // smart dashes back to hyphen-minus
}

export function decodeSaveCode(code: string): SaveData {
  if (typeof code !== 'string') throw new SaveCodeError('save.error.empty');
  const text = sanitize(code);
  if (text.length === 0) throw new SaveCodeError('save.error.empty');
  if (text.length > saveTuning.maxCodeChars) throw new SaveCodeError('save.error.tooLong');

  // Quotes, brackets or a sentence before the code are skipped by finding the prefix.
  const found = findCode(text);
  if (!found) throw new SaveCodeError('save.error.notCode');
  const { prefix } = found;

  const rest = text.slice(found.at + prefix.length);
  const dot = rest.indexOf('.');
  if (dot < 0) throw new SaveCodeError('save.error.cutOff');
  const payload = rest.slice(0, dot);
  const given = rest.slice(dot + 1, dot + 1 + CHECKSUM_LEN).toLowerCase();
  if (given.length < CHECKSUM_LEN) throw new SaveCodeError('save.error.cutOff');
  if (checksum(prefix + payload) !== given) throw new SaveCodeError('save.error.damaged');

  let json: string;
  try {
    const bytes = fromBase64Url(payload);
    const limit = saveTuning.maxInflatedBytes;
    const inflated = inflateSync(bytes, { out: new Uint8Array(limit) });
    if (inflated.length >= limit) throw new Error('too large');
    json = strFromU8(inflated);
  } catch (cause) {
    throw new SaveCodeError('save.error.unpack', { cause });
  }

  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (cause) {
    throw new SaveCodeError('save.error.unreadable', { cause });
  }

  try {
    return migrate(raw);
  } catch (cause) {
    if (cause instanceof SaveFormatError && cause.kind === 'future') throw new SaveCodeError('save.error.future', { cause });
    throw new SaveCodeError('save.error.invalid', { cause });
  }
}
