// The crew radio: the sim's way of talking to the player.
//
// The sim never writes text. It posts a call with a string-table key and some
// numbers; the screen turns that into words (src/data/strings/). That keeps
// every player-facing word in one place, ready for voice lines later.
// Pure: no DOM, no clock, no Math.random.

import tuning from '../data/tuning/drilling.json';

/** Who is talking. Each has a voice and a colour on the radio strip. */
export type Speaker = 'toolpush' | 'mudLogger' | 'derrickhand' | 'floorhand' | 'directional';

/** How urgent a call is: white, amber or red on the strip. */
export type Urgency = 'info' | 'warn' | 'danger';

export interface RadioCall {
  /** Counts up from 1, so the screen can tell a new call from an old one. */
  id: number;
  /** Game second of the tour when it was said. */
  atSeconds: number;
  speaker: Speaker;
  /** String-table key, for example `radio.connection`. */
  key: string;
  /** Numbers and words the line fills in. */
  params: Record<string, number | string>;
  urgency: Urgency;
}

export interface RadioLog {
  calls: RadioCall[];
  nextId: number;
  /** Game second until which each key stays quiet. */
  quietUntil: Record<string, number>;
}

/** How many calls the log keeps. Older ones drop off. */
const KEEP = 30;

export function createRadio(): RadioLog {
  return { calls: [], nextId: 1, quietUntil: {} };
}

/**
 * Posts a call unless the same key spoke too recently. Returns true if it went out.
 * `quietSeconds` overrides the default cooldown (0 means always say it).
 */
export function say(
  log: RadioLog,
  atSeconds: number,
  speaker: Speaker,
  key: string,
  urgency: Urgency,
  params: Record<string, number | string> = {},
  quietSeconds: number = tuning.radio.cooldownSeconds,
): boolean {
  const until = log.quietUntil[key];
  if (until !== undefined && atSeconds < until) return false;
  log.calls.push({ id: log.nextId++, atSeconds, speaker, key, params, urgency });
  if (log.calls.length > KEEP) log.calls.splice(0, log.calls.length - KEEP);
  log.quietUntil[key] = atSeconds + quietSeconds;
  return true;
}

/** The newest call, if any. */
export function latest(log: RadioLog): RadioCall | undefined {
  return log.calls[log.calls.length - 1];
}
