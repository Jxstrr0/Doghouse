// Which recorded crew line goes with a radio call (plan v2, milestone 7).
//
// The sim posts radio calls with a string key (src/sim/radio.ts); the strip
// shows the words. When a call has recorded voices, this picks one of them.
// A key with several lines is a pool: the call's id chooses, so a replayed
// tour says the same thing at the same moment and nothing here needs a dice.
//
// Pure: no Web Audio, no fetch. src/audio/synth.ts loads and plays the file.

import esker from '../data/voice/esker.json';
import coldspring from '../data/voice/coldspring.json';
import type { RadioCall } from '../sim/radio';

/** One recorded pack: its folder, its lines and which calls and events say them. */
export interface VoicePack {
  pack: string;
  lines: Record<string, { file: string; speaker: string }>;
  radio: Record<string, string[]>;
  events: Record<string, string[]>;
}

/**
 * Every recorded pack, in the order they were made: Esker Plains (milestone 7),
 * then Coldspring Foothills (milestone 8). A call is voiced in one pack only.
 */
export const VOICE_PACKS: readonly VoicePack[] = [esker, coldspring];

export type VoiceLineId = keyof typeof esker.lines | keyof typeof coldspring.lines;
export type VoiceEvent = keyof typeof esker.events | keyof typeof coldspring.events;

// The packs merged into one lookup. Each line remembers its pack's folder.
const radio: Record<string, string[]> = Object.assign({}, ...VOICE_PACKS.map((p) => p.radio));
const events: Record<string, string[]> = Object.assign({}, ...VOICE_PACKS.map((p) => p.events));
const lines: Record<string, { path: string; speaker: string }> = Object.fromEntries(
  VOICE_PACKS.flatMap((p) => Object.entries(p.lines).map(([id, l]) => [id, { path: `${p.pack}${l.file}`, speaker: l.speaker }])),
);

/** The pool key for a call: its string key, plus the rock for "into the ..." calls. */
export function voiceKey(call: Pick<RadioCall, 'key' | 'params'>): string {
  if (call.key === 'radio.newRock' && typeof call.params.rock === 'string') return `${call.key}:${call.params.rock}`;
  return call.key;
}

/** Picks from a pool by a counting number, the same way every time. */
function fromPool(pool: string[] | undefined, n: number): string | null {
  if (!pool || pool.length === 0) return null;
  return pool[((Math.trunc(n) % pool.length) + pool.length) % pool.length] ?? null;
}

/** The recorded line for this radio call, or null if the call has no voice. */
export function voiceLineFor(call: Pick<RadioCall, 'id' | 'key' | 'params'>): string | null {
  return fromPool(radio[voiceKey(call)], call.id);
}

/** The recorded line for something that is not a radio call (the company man's cost calls, for example). */
export function voiceLineForEvent(event: VoiceEvent, n = 0): string | null {
  return fromPool(events[event], n);
}

/** Where a line's file is served from, relative to the page (its pack's folder and file name). */
export function voiceFile(line: string): string | null {
  return lines[line]?.path ?? null;
}
