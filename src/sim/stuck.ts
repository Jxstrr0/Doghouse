// Stuck pipe (Kelbo, 18 Dec 2026; docs/SIM.md, Stuck pipe): the string
// can stick three ways, and the driller either jars it free or calls it and
// goes fishing. Numbers in src/data/tuning/stuck.json.
//
//   differential  the pipe has sat still with a big overbalance against
//                 open permeable rock: the mud pressure holds it to the wall
//   packOff       cuttings (or swelling shale) pack round the bottom-hole
//                 assembly when the hole is dirty and the pipe moves, or the
//                 pumps are off
//   salt          open salt has crept in round the string (salt.ts)
//
// Stuck, the string can't turn or go down (tour.ts holds the rotary and the
// weight at zero) but the pumps still run, so a kick can still be killed.
// Each jar hit is one roll; fishing is one roll, and a failed fish means a
// sidetrack: a whipstock and the lost section drilled again, as a timed job.
//
// Pure: no DOM, no clock, no Math.random. The rolls use the stuck stream.

import tuning from '../data/tuning/stuck.json';
import wellTuning from '../data/tuning/well.json';
import type { Rng } from './rng';

export type StuckKind = 'differential' | 'packOff' | 'salt';

/** The string while it's stuck. */
export interface StuckPipe {
  kind: StuckKind;
  /** When it stuck, game seconds, and where, ft (measured depth of the bit). */
  atSeconds: number;
  depthFt: number;
  /** Jar hits so far. */
  hits: number;
  /** Game seconds left in the jar hit under way (0: none). */
  jarLeft: number;
  /** Game seconds left fishing, or sidetracking once the fish is lost (0: neither). */
  fishLeft: number;
  /** The fish didn't come: the crew is drilling round it. */
  sidetrack: boolean;
}

/** Stuck pipe on the tour, saved with it (save 16). */
export interface StuckState {
  pipe: StuckPipe | null;
  /** Fishing tools, the string left in the hole and whipstocks, dollars (the well's other costs). */
  dollars: number;
  /** Times the string stuck this well, and how many of those ended in a sidetrack. */
  times: number;
  sidetracks: number;
}

export function newStuck(): StuckState {
  return { pipe: null, dollars: 0, times: 0, sidetracks: 0 };
}

/** What the string is doing this step, for the sticking rolls. */
export interface StickingNow {
  /** Minutes the pipe has sat without turning. */
  stillMinutes: number;
  /** The biggest overbalance against open permeable rock, psi (0 if none). */
  permeableOverbalancePsi: number;
  /** HOLE %: 100 is a clean, full-gauge hole. */
  holePct: number;
  /** The salt's closing, 0 to 100 (salt.ts tightPct). */
  saltTightPct: number;
  /** The string is moving along the hole: a connection or a trip. */
  moving: boolean;
  pumpsOn: boolean;
}

/**
 * The chance a minute that each kind of sticking takes hold (stuck.json):
 *   differential = perMinute × (1 + (overbalance − limit) / perExtraPsi),
 *                  once still past well.json sticking.stillMinutes with the
 *                  overbalance past sticking.overbalancePsi
 *   packOff      = perMinute × (holePct limit − HOLE %) / holePct limit,
 *                  while moving or with the pumps off
 *   salt         = perMinute × (tight − limit) / (100 − limit), while moving
 */
export function stickingPerMinute(now: StickingNow): Record<StuckKind, number> {
  const s = wellTuning.sticking;
  const d = tuning.differential;
  const differential =
    now.stillMinutes > s.stillMinutes && now.permeableOverbalancePsi > s.overbalancePsi
      ? d.perMinute * (1 + (now.permeableOverbalancePsi - s.overbalancePsi) / d.perExtraPsi)
      : 0;
  const p = tuning.packOff;
  const packOff = (now.moving || !now.pumpsOn) && now.holePct < p.holePct ? (p.perMinute * (p.holePct - now.holePct)) / p.holePct : 0;
  const t = tuning.salt;
  const salt = now.moving && now.saltTightPct > t.tightPct ? (t.perMinute * (now.saltTightPct - t.tightPct)) / (100 - t.tightPct) : 0;
  return { differential, packOff, salt };
}

/**
 * One step's roll: returns the kind that stuck, or null. A chance a minute
 * of r over `minutes` sticks with 1 − e^(−r × minutes).
 */
export function rollSticking(now: StickingNow, minutes: number, rng: Rng): StuckKind | null {
  const rates = stickingPerMinute(now);
  const total = rates.differential + rates.packOff + rates.salt;
  if (total <= 0) return null;
  const roll = rng.next();
  if (roll >= 1 - Math.exp(-total * minutes)) return null;
  // Which kind: in proportion to the rates.
  let pick = rng.next() * total;
  for (const kind of ['differential', 'packOff', 'salt'] as const) {
    pick -= rates[kind];
    if (pick < 0) return kind;
  }
  return 'salt';
}

/** A jar hit's chance of freeing the pipe: the kind's chance, fading as it sits (e^(−hours / fadeHours)). */
export function jarChance(pipe: StuckPipe, nowSeconds: number): number {
  const hours = Math.max(0, nowSeconds - pipe.atSeconds) / 3600;
  return tuning.jar.chance[pipe.kind] * Math.exp(-hours / tuning.jar.fadeHours);
}

/** How long fishing takes at a depth, game seconds. */
export function fishSeconds(depthFt: number): number {
  return (tuning.fish.hours + (tuning.fish.hoursPer1000Ft * depthFt) / 1000) * 3600;
}

/** How long the sidetrack takes, game seconds: the whipstock, then the lost section drilled again. */
export function sidetrackSeconds(): number {
  const s = tuning.sidetrack;
  return (s.hours + s.ft / s.ftPerHour) * 3600;
}

/** True while the crew is fishing or sidetracking (the clock runs at the crew's pace). */
export function fishing(stuck: StuckState): boolean {
  return (stuck.pipe?.fishLeft ?? 0) > 0;
}
