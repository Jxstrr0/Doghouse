// How fast game time runs, and the game's wall clock.
//
// The speed is set by what the rig is doing (plan v2, time.json): played
// drilling at 60x, routine connections and trips by the crew at 240x, casing
// and cement at 1440x, played
// connections and flow checks at 15x, shut-in at 10x (60x waiting on kill
// mud once the pressures are read, 30x circulating a kill). Any warning sign drops
// the crew clock, and the fast button, back to played time, so the player
// never misses a kick at speed.
//
// Pausing is the screen's job: a paused game just isn't stepped.
// Pure: the screen tells it how much real time passed.

import calls from '../data/tuning/drilling.json';
import time from '../data/tuning/time.json';
import { lamps, slowsClock } from './alarms';
import { callThresholds } from './assists';
import { stoppedWork } from './crew';
import { REGIONS } from './data';
import { fishing } from './stuck';
import { getWell, shownGasUnits, step, type Inputs, type TourState } from './tour';

export type Speed = 'normal' | 'fast';

/**
 * A warning sign the crew would stop for: a lamp that slows the clock, a pit
 * gain, gas coming up, or the well flowing with the pumps off.
 */
export function warningSign(state: TourState): boolean {
  const gas = shownGasUnits(state);
  const at = callThresholds(state.assists);
  const pumpsOff = state.live.gpm <= 0;
  return (
    slowsClock(state) ||
    state.pit.shownBbl >= at.pitGainBbl ||
    gas >= at.gasUnits ||
    (pumpsOff && state.live.flowOutBblMin > calls.flowCheck.flowingBblPerMin)
  );
}

/** True if the crew called a warning or danger on the radio in the last few game minutes. */
export function recentCrewCall(state: TourState): boolean {
  const since = state.seconds - time.fastCallSeconds;
  return state.radio.calls.some((c) => c.urgency !== 'info' && c.atSeconds >= since);
}

/**
 * Steady fast mode (an assist): true when a warning sign should turn the
 * fast button off for good, so it stays off until the player turns it on.
 */
export function steadyFastDrops(state: TourState, speed: Speed): boolean {
  return speed === 'fast' && state.assists.steadyFast && (warningSign(state) || recentCrewCall(state));
}

/** Game seconds per real second right now. */
export function timeScale(state: TourState, speed: Speed): number {
  // A lost-time stop: the clock runs on to the next crew change at the
  // crew's casing pace, unless the well shows a sign.
  if (stoppedWork(state) && !warningSign(state)) return time.crew.casing;
  // Fishing for stuck pipe, or sidetracking round it: the crew's job, at
  // the casing pace, unless the well shows a sign.
  if (fishing(state.stuck) && !warningSign(state)) return time.crew.casing;
  switch (state.mode) {
    case 'shutIn':
      // Circulating a kill at 30x; waiting on kill mud at 60x once the
      // pressures are read (back to 10x if the shoe is getting close).
      if (state.live.gpm > 0) return killCirculationScale(state);
      if (state.live.shutInSettled && lamps(state).shoe === 'off') return time.shutInWaiting;
      return time.shutIn;
    case 'flowCheck':
      // The Auto flow check assist's check before a connection runs at the
      // crew's pace unless it finds something.
      if (state.flowCheck.thenConnection && !warningSign(state)) return time.crew.connection;
      return time.flowCheck;
    case 'connection':
      return warningSign(state) ? time.playedConnection : time.crew.connection;
    case 'trip':
      return warningSign(state) ? time.played : time.crew.trip;
    case 'casing':
      return warningSign(state) ? time.played : time.crew.casing;
    case 'casingPoint':
      // Offshore, waiting on weather to bring the casing aboard: a day in a minute.
      if (state.sea?.waitingFor && !warningSign(state)) return time.crew.waitOnWeather;
      if (speed === 'fast' && !warningSign(state) && !recentCrewCall(state)) return time.fast;
      return time.played;
    case 'leakOff':
      return warningSign(state) ? time.played : time.crew.leakOff;
    default: {
      const quiet = !warningSign(state) && !recentCrewCall(state);
      if (speed === 'fast' && quiet) return time.fast;
      // A stuck string isn't quiet drilling: jarring plays at the played clock.
      if (state.mode === 'drilling' && quiet && !state.stuck.pipe) return time.played * quietDrillingScale(state);
      return time.played;
    }
  }
}

/** The region's quiet drilling clock, a multiple of the played clock (regions.json quietDrillingScale; 1 if not set). */
export function quietDrillingScale(state: TourState): number {
  return REGIONS[getWell(state.wellId).region]?.quietDrillingScale ?? 1;
}

/**
 * A kill circulation runs at killCirculation (30x), but never takes more
 * than killCirculationMaxRealMinutes of real time for one full circulation
 * (the kill sheet's strokes at the slow rate): a deep well's kill speeds up
 * so it plays about as long as a shallow one.
 */
export function killCirculationScale(state: TourState): number {
  const sheet = state.killSheet;
  if (!sheet) return time.killCirculation;
  const circulationSeconds = ((sheet.strokesToBit + sheet.strokesBitToSurface) / sheet.scrSpm) * 60;
  const maxMinutes = REGIONS[getWell(state.wellId).region]?.killCirculationMaxRealMinutes ?? time.killCirculationMaxRealMinutes;
  return Math.max(time.killCirculation, circulationSeconds / (maxMinutes * 60));
}

/** True while the crew is running the clock fast (for the screen to say so). */
export function crewClock(state: TourState): boolean {
  const crewWork = fishing(state.stuck) || state.mode === 'connection' || state.mode === 'trip' || state.mode === 'casing' || state.mode === 'leakOff' || !!state.sea?.waitingFor;
  return crewWork && !warningSign(state);
}

/**
 * Runs the tour forward for `realSeconds` of real time, in steps of at most
 * one game second. Returns the game seconds it ran.
 */
export function advance(state: TourState, inputs: Inputs, realSeconds: number, speed: Speed): number {
  let realLeft = Math.max(0, realSeconds);
  let ran = 0;
  // Crew tasks run riskier with the fast button on (safety.json).
  state.crew.fast = speed === 'fast';
  while (realLeft > 1e-9 && state.mode !== 'done') {
    // Asked every step, because the speed can change mid-way (a lamp lights,
    // the well is shut in).
    const scale = timeScale(state, speed);
    const dt = Math.min(time.maxStepSeconds, realLeft * scale);
    step(state, inputs, dt);
    realLeft -= dt / scale;
    ran += dt;
  }
  return ran;
}

/** The wall clock in the cab: month, day and time of day. */
export function wallClock(state: TourState): { month: number; day: number; hour: number; minute: number } {
  const start = getWell(state.wellId).start;
  const total = start.minute + Math.floor(state.seconds / 60);
  const days = Math.floor(total / 1440);
  const inDay = total - days * 1440;
  return {
    month: start.month,
    day: start.day + days, // milestone 1 tours stay inside one month
    hour: Math.floor(inDay / 60),
    minute: inDay % 60,
  };
}
