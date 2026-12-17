// Which recorded crew line goes with a radio call (plan v2, milestone 7).
//
// The sim posts radio calls with a string key (src/sim/radio.ts); the strip
// shows the words. When a call has recorded voices, this picks one of them.
// A key with several lines is a pool: the call's id chooses, so a replayed
// tour says the same thing at the same moment and nothing here needs a dice.
//
// Pure: no Web Audio, no fetch. src/audio/synth.ts loads and plays the file.

import pack from '../data/voice/esker.json';
import type { RadioCall } from '../sim/radio';

export type VoiceLineId = keyof typeof pack.lines;
export type VoiceEvent = keyof typeof pack.events;

const radio: Record<string, string[]> = pack.radio;
const events: Record<string, string[]> = pack.events;
const lines: Record<string, { file: string; speaker: string }> = pack.lines;

/** Where the pack's files are served from, relative to the page. */
export const VOICE_PACK = pack.pack;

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

/** The file a line is in, under VOICE_PACK. */
export function voiceFile(line: string): string | null {
  return lines[line]?.file ?? null;
}
