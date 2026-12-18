// Region music (docs/MUSIC.md): which piece plays where, when, and how loud.
// Kelbo's rule (18 Dec 2026): recorded audio stays modest and never
// saturates the game. So a piece plays once and is followed by minutes of
// silence; in the cab it is rare, waits for the well to be calm, sits under
// the rig sounds, and drops out the moment anything goes amber. It never
// plays during well control or a stop-work (plan v2.1).
//
// Pure: no Web Audio, no DOM. The player that turns this into sound reads
// musicGain() each frame and fades toward it with fadeStep().
// Numbers in src/data/tuning/music.json.

import t from '../data/tuning/music.json';
import type { LampLevel } from '../sim/alarms';
import type { Mode } from '../sim/tour';

/** Where the player is: off the rig floor (menus, plan, report) or in the cab. */
export type MusicScene = 'menu' | 'region' | 'cab';

export type Stinger = keyof typeof t.stingers;

/** The track for a scene: the menu's off a region, the region's on its screens and in its cab. */
export function trackFor(scene: MusicScene, regionId: string | null): string {
  if (scene === 'menu' || !regionId) return t.menuTrack;
  return (t.regions as Record<string, string>)[regionId] ?? t.menuTrack;
}

/** A track's or stinger's address on the assets host. */
export function musicUrl(name: string): string {
  return `${t.baseUrl}${name}-${t.version}.mp3`;
}

/** A stinger's file name. */
export function stingerFor(stinger: Stinger): string {
  return t.stingers[stinger];
}

/** What the music needs to know about the tour at one moment. */
export interface MusicWatch {
  lamps: Record<string, LampLevel>;
  mode: Mode;
  /** A stop-work or incident is being handled (the crew is down or the job stopped). */
  stopWork: boolean;
  lost: boolean;
  /** A kill is being circulated. */
  killing: boolean;
}

/** Modes that are well control: no music while the well is in one. */
const WELL_CONTROL: readonly Mode[] = ['flowCheck', 'shutIn'];

/** True when nothing on the rig keeps the music out: every lamp dark or white, no well control, no stop-work. */
export function wellIsQuiet(w: MusicWatch): boolean {
  if (w.lost || w.stopWork || w.killing || WELL_CONTROL.includes(w.mode)) return false;
  return Object.values(w.lamps).every((l) => l === 'off' || l === 'on');
}

/** Real seconds the well has been quiet: counts up while quiet, back to 0 the moment it isn't. */
export function calmAfter(calm: number, quiet: boolean, dtSeconds: number): number {
  return quiet ? calm + dtSeconds : 0;
}

/** Decibels to a gain. */
export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * How loud the music should be, 0 to 1 before the slider: full off the rig
 * floor; in the cab, cabDuckDb under once the well has been calm for
 * calmSeconds, and silent otherwise.
 */
export function musicGain(scene: MusicScene, calmSeconds: number, quietNow: boolean): number {
  if (scene !== 'cab') return 1;
  if (!quietNow || calmSeconds < t.calmSeconds) return 0;
  return dbToGain(t.cabDuckDb);
}

/**
 * Whether a new piece may start now. Pieces never loop: off the rig floor one
 * starts on arriving and then waits gapMenuSeconds after the last ended; in
 * the cab one needs the well calm for calmSeconds and gapCabSeconds since the
 * last ended. sinceLastEnd is Infinity before the first piece.
 */
export function mayStart(scene: MusicScene, sinceLastEndSeconds: number, calmSeconds: number, quietNow: boolean): boolean {
  if (scene !== 'cab') return sinceLastEndSeconds >= t.gapMenuSeconds;
  return quietNow && calmSeconds >= t.calmSeconds && sinceLastEndSeconds >= t.gapCabSeconds;
}

/** One frame's fade toward the target: out over fadeOutSeconds, in over fadeInSeconds (straight lines). */
export function fadeStep(current: number, target: number, dtSeconds: number): number {
  if (current > target) return Math.max(target, current - dtSeconds / t.fadeOutSeconds);
  return Math.min(target, current + dtSeconds / t.fadeInSeconds);
}
