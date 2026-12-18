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

// ------------------------------------------------------------- the director
// One small state machine the player asks every frame: what to start, when a
// piece is over, and how loud it should be. Still pure, so the rules above
// can be tested without a browser.

/** What the director remembers between frames. */
export interface MusicDirector {
  /** The file playing now (a track or a stinger), or null in the silence between. */
  playing: string | null;
  /** The fade's level, 0 to 1, before the slider. */
  gain: number;
  /** Seconds since the last piece ended (Infinity before the first). */
  sinceEnd: number;
  /** Seconds the well has been quiet in the cab (0 off the rig floor). */
  calm: number;
  /** The piece playing is fading out for good (a lamp lit, the scene changed). */
  over: boolean;
}

export function newDirector(): MusicDirector {
  return { playing: null, gain: 0, sinceEnd: Infinity, calm: 0, over: false };
}

/** One frame, as the player sees it. */
export interface MusicFrame {
  scene: MusicScene;
  regionId: string | null;
  /** wellIsQuiet() for the tour now (ignored off the rig floor). */
  quiet: boolean;
  /** Real seconds since the last frame (0 while the cab is paused). */
  dt: number;
  /** The piece that was playing reached its end (or couldn't load). */
  ended: boolean;
  /** A stinger to play now, over whatever is playing (the report has just opened). */
  stinger: Stinger | null;
}

/** What the player should do this frame. */
export interface MusicOrders {
  /** A file to start from the top (replacing anything playing). */
  start: string | null;
  /** Stop what is playing. */
  stop: boolean;
  /** The fade's level now, 0 to 1, before the slider. */
  gain: number;
}

/** Steps the director one frame and says what to play. Changes `d`. */
export function directMusic(d: MusicDirector, f: MusicFrame): MusicOrders {
  d.calm = f.scene === 'cab' ? calmAfter(d.calm, f.quiet, f.dt) : 0;
  // A stinger cuts in at once, at full level, over whatever is playing.
  if (f.stinger) {
    d.playing = stingerFor(f.stinger);
    d.gain = 1;
    d.over = false;
    return { start: d.playing, stop: false, gain: 1 };
  }
  let stop = false;
  if (d.playing && f.ended) end(d);
  if (d.playing) {
    // In the cab the level drops to nothing the moment the well isn't calm,
    // and a piece that drops out is over: it fades out and doesn't come back.
    const target = musicGain(f.scene, d.calm, f.quiet);
    if (target === 0) d.over = true;
    d.gain = fadeStep(d.gain, d.over ? 0 : target, f.dt);
    if (d.over && d.gain <= 0) {
      end(d);
      stop = true;
    }
    return { start: null, stop, gain: d.gain };
  }
  d.sinceEnd += f.dt;
  if (mayStart(f.scene, d.sinceEnd, d.calm, f.quiet)) {
    d.playing = trackFor(f.scene, f.regionId);
    d.gain = 0; // fades in
    return { start: d.playing, stop: false, gain: 0 };
  }
  return { start: null, stop: false, gain: 0 };
}

function end(d: MusicDirector): void {
  d.playing = null;
  d.gain = 0;
  d.over = false;
  d.sinceEnd = 0;
}
