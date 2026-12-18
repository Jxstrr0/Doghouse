// Heat (docs/rules/OSSARA.md, section 4): the bottom of a deep hole is hot,
// circulating cools it, and with the pumps off it heats back up. Over its
// rating the MWD tool behind the bit goes dark. The crew feels a desert
// afternoon too. Tuning in src/data/tuning/heat.json. Pure.

import tuning from '../data/tuning/heat.json';
import drilling from '../data/tuning/drilling.json';
import { temperatureF } from './drilling';

/** Heat, saved with the tour. */
export interface HeatState {
  /** The temperature at the bottom of the hole, where the MWD tool sits, °F. */
  bottomF: number;
  /** The MWD tool is over its rating and reading nothing. */
  mwdDark: boolean;
  /** A drilling break the MWD missed: the mud logger calls it when the cuttings reach the shakers. */
  lateBreak: { atSeconds: number; ftHr: number } | null;
  /** The heat rule is on for the crew (air over crewHotF). */
  crewHot: boolean;
}

export function newHeat(bottomF: number): HeatState {
  return { bottomF, mwdDark: false, lateBreak: null, crewHot: false };
}

/** Static temperature at a TVD, °F: the surface plus the region's gradient. */
export function staticF(tvdFt: number, gradientPer100Ft: number): number {
  return temperatureF(tvdFt, gradientPer100Ft);
}

/** The flowline temperature for a static bottom temperature, °F. */
export function flowlineF(bottomStaticF: number): number {
  const surface = drilling.temperature.surfaceF;
  return surface + tuning.flowlineShare * (bottomStaticF - surface);
}

/**
 * Where the bottom of the hole settles, °F: circulating,
 *   T = T_static - coolShare x (T_static - T_flowline)
 * and with the pumps off, T_static.
 */
export function settleF(bottomStaticF: number, circulating: boolean): number {
  return circulating ? bottomStaticF - tuning.coolShare * (bottomStaticF - flowlineF(bottomStaticF)) : bottomStaticF;
}

/** One step: the bottom moves toward where it settles, by its half-life (cooling fast, heating slow). */
export function stepBottomF(heat: HeatState, bottomStaticF: number, gpm: number, hours: number): void {
  const circulating = gpm >= tuning.minGpm;
  const target = settleF(bottomStaticF, circulating);
  const halfLife = circulating ? tuning.coolHalfLifeHours : tuning.reheatHalfLifeHours;
  heat.bottomF += (target - heat.bottomF) * (1 - 0.5 ** (hours / halfLife));
}

/** The MWD tool's rating, °F. */
export function mwdLimitF(hiTemp: boolean): number {
  return hiTemp ? tuning.hiTempMwdLimitF : tuning.mwdLimitF;
}

/** Goes dark over the rating, comes back once mwdRecoverF under it. Returns 'dark' or 'back' on a change. */
export function updateMwd(heat: HeatState, limitF: number): 'dark' | 'back' | null {
  if (!heat.mwdDark && heat.bottomF > limitF) {
    heat.mwdDark = true;
    return 'dark';
  }
  if (heat.mwdDark && heat.bottomF < limitF - tuning.mwdRecoverF) {
    heat.mwdDark = false;
    return 'back';
  }
  return null;
}

/** The heat rule for the crew: on over crewHotF, off once the air is crewHotHysteresisF under it. */
export function updateCrewHeat(heat: HeatState, airF: number): 'on' | 'off' | null {
  if (!heat.crewHot && airF > tuning.crewHotF) {
    heat.crewHot = true;
    return 'on';
  }
  if (heat.crewHot && airF < tuning.crewHotF - tuning.crewHotHysteresisF) {
    heat.crewHot = false;
    return 'off';
  }
  return null;
}
