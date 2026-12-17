// How fast game time runs, and the game's wall clock.
//
// Played time is 1 game minute per real second. Routine connections and
// trips are done by the crew on a fast clock, but drop to played time the
// moment a warning sign shows, so the player never misses a kick at speed.
// The fast button speeds up played time unless a lamp is lit. Shut in, the
// clock slows so the pressures can be read.
//
// Pausing is the screen's job: a paused game just isn't stepped.
// Pure: the screen tells it how much real time passed.

import calls from '../data/tuning/drilling.json';
import time from '../data/tuning/time.json';
import { anyLampLit } from './alarms';
import { getWell, step, type Inputs, type TourState } from './tour';

export type Speed = 'normal' | 'fast';

/**
 * A warning sign the crew would stop for: any lit lamp, a pit gain, gas
 * coming up, or the well flowing with the pumps off.
 */
export function warningSign(state: TourState): boolean {
  const c = calls.calls;
  const gas = state.gas.backgroundUnits + state.gas.arrivedUnits;
  const pumpsOff = state.live.gpm <= 0;
  return (
    anyLampLit(state) ||
    state.pit.shownBbl >= c.pitGainBbl ||
    gas >= c.gasUnits ||
    (pumpsOff && state.live.influxBblMin > calls.flowCheck.flowingBblPerMin)
  );
}

/** Game seconds per real second right now. */
export function timeScale(state: TourState, speed: Speed): number {
  if (state.mode === 'shutIn') return time.shutIn;
  const sign = warningSign(state);
  if ((state.mode === 'connection' || state.mode === 'trip') && !sign) return time.crew[state.mode];
  if (speed === 'fast' && !anyLampLit(state)) return time.played * time.fastMultiplier;
  return time.played;
}

/** True while the crew is running the clock fast (for the screen to say so). */
export function crewClock(state: TourState): boolean {
  return (state.mode === 'connection' || state.mode === 'trip') && !warningSign(state);
}

/**
 * Runs the tour forward for `realSeconds` of real time, in steps of at most
 * one game second. Returns the game seconds it ran.
 */
export function advance(state: TourState, inputs: Inputs, realSeconds: number, speed: Speed): number {
  let realLeft = Math.max(0, realSeconds);
  let ran = 0;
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
