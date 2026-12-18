// The sea on a tour offshore (docs/rules/GREYBANKS.md, sections 3 and 4):
// the 6-hour blocks moving on as the tour runs, waiting on weather at a
// casing point, and the crane lifts from the supply boat. The formulas are
// src/sim/sea.ts; this file keeps the tour's part of it out of tour.ts.
//
// Pure: no DOM, no clock, no Math.random. The sea has its own random stream
// (`sea`), so the weather never depends on how the well is played.

import { RIGS, tempGradientOf, type RegionSpec, type WellSpec } from './data';
import { rollTask } from './crew';
import { mudlineFt, offshoreTempF } from './offshore';
import { say } from './radio';
import type { Rng } from './rng';
import { advanceSea, casingAllowed, casingLimitFt, craneFactor, hoursUntilUnder, hsFt, newSea, outlook, type SeaState } from './sea';
import { temperatureF } from './drilling';
import safety from '../data/tuning/safety.json';
import type { TourState } from './tour';

/** The sea through an offshore tour, saved with it. */
export interface SeaTour {
  /** The wave blocks and the outlook drawn ahead. */
  sea: SeaState;
  /** What the crew is waiting on weather for, if anything (the jackup waits only to bring casing aboard). */
  waitingFor: 'casing' | null;
  /** Game seconds spent waiting on weather this tour (daywork pays them at cost; rules page, section 4). */
  waitSeconds: number;
  /** New mud brought aboard since the last crane lift, bbl. */
  craneBbl: number;
}

/** Minutes since midnight on the well's first day. */
function clockMinutes(well: WellSpec, seconds: number): number {
  return well.start.minute + seconds / 60;
}

/** The sea at the start of a tour, or null for a land well. */
export function newSeaTour(well: WellSpec, region: RegionSpec, rng: Rng): SeaTour | null {
  if (!region.sea || !RIGS[well.rig]?.offshore) return null;
  return { sea: newSea(region.sea, clockMinutes(well, 0), rng), waitingFor: null, waitSeconds: 0, craneBbl: 0 };
}

/** Significant wave height now, ft (0 on land). */
export function seaNowFt(state: TourState, well: WellSpec, region: RegionSpec): number {
  if (!state.sea || !region.sea) return 0;
  return hsFt(state.sea.sea, region.sea, well.start.month, clockMinutes(well, state.seconds));
}

/** The forecast for the next three days, or null on land. */
export function seaOutlook(state: TourState, well: WellSpec, region: RegionSpec): ReturnType<typeof outlook> | null {
  if (!state.sea || !region.sea) return null;
  return outlook(state.sea.sea, region.sea, well.start.month);
}

/**
 * True when the casing job may start now. If the sea is too big, the
 * toolpush calls a weather wait, and the crew waits at the casing point (the
 * clock runs at the crew's weather pace) until it drops.
 */
export function casingMayStart(state: TourState, well: WellSpec, region: RegionSpec): boolean {
  if (!state.sea) return true;
  const hs = seaNowFt(state, well, region);
  if (casingAllowed(well.rig, hs)) return true;
  if (state.sea.waitingFor !== 'casing') {
    state.sea.waitingFor = 'casing';
    const limit = casingLimitFt(well.rig) ?? 0;
    const blocks = seaOutlook(state, well, region) ?? [];
    const hours = hoursUntilUnder(blocks.slice(1), limit);
    const params = { hsFt: Math.round(hs), limitFt: limit };
    if (hours === null) say(state.radio, state.seconds, 'toolpush', 'radio.weatherWaitLong', 'info', params, 0);
    else say(state.radio, state.seconds, 'toolpush', 'radio.weatherWait', 'info', { ...params, waitHours: hours + 6 }, 0);
  }
  return false;
}

/**
 * The sea's part of one step: the blocks move on, a weather wait counts its
 * time, and returns true on the step the sea drops enough for the waiting
 * casing job to start.
 */
export function updateSea(state: TourState, well: WellSpec, region: RegionSpec, rng: Rng, dtSeconds: number): boolean {
  const s = state.sea;
  if (!s || !region.sea) return false;
  advanceSea(s.sea, region.sea, clockMinutes(well, state.seconds), rng);
  if (s.waitingFor !== 'casing') return false;
  // Anything but sitting at the casing point (a shut-in, say) ends the wait;
  // asking for the casing again starts a new one if the sea is still up.
  if (state.mode !== 'casingPoint') {
    s.waitingFor = null;
    return false;
  }
  s.waitSeconds += dtSeconds;
  const hs = seaNowFt(state, well, region);
  if (!casingAllowed(well.rig, hs)) return false;
  s.waitingFor = null;
  say(state.radio, state.seconds, 'toolpush', 'radio.weatherClear', 'info', { hsFt: Math.round(hs) }, 0);
  return true;
}

/** A crane lift from the supply boat: a crew task whose chance climbs with the sea. */
export function craneLift(state: TourState, well: WellSpec, region: RegionSpec, rng: Rng): void {
  if (!state.sea) return;
  rollTask(state, well, 'craneLift', rng, craneFactor(seaNowFt(state, well, region)));
}

/** New mud brought aboard (to replace losses): a crane lift for every craneLiftBbl. */
export function mudAboard(state: TourState, well: WellSpec, region: RegionSpec, bbl: number, rng: Rng): void {
  const s = state.sea;
  if (!s || bbl <= 0) return;
  s.craneBbl += bbl;
  while (s.craneBbl >= safety.tasks.craneLiftBbl) {
    s.craneBbl -= safety.tasks.craneLiftBbl;
    craneLift(state, well, region, rng);
  }
}

/**
 * The rock's temperature at a true vertical depth, °F. On land it starts at
 * the surface (plan v2.1); offshore it starts at the seabed's cold water
 * (rules page, section 1).
 */
export function wellTempF(well: WellSpec, region: RegionSpec, tvdFt: number): number {
  const offshore = RIGS[well.rig]?.offshore;
  if (offshore && region.sea && well.waterDepthFt !== undefined) {
    return offshoreTempF(tvdFt, mudlineFt(offshore.airGapFt, well.waterDepthFt), region.sea.seabedF, region.tempGradientPer100Ft);
  }
  return temperatureF(tvdFt, tempGradientOf(well));
}
