// Salt (docs/rules/OSSARA.md, section 3): open salt creeps into the hole
// unless the mud holds it back, and water-based mud dissolves it. Tuning in
// src/data/tuning/salt.json. Pure: the tour calls updateSalt each step.

import tuning from '../data/tuning/salt.json';
import type { WellSpec } from './data';
import { temperatureF } from './drilling';

/** The salt in the open hole, saved with the tour. */
export interface SaltState {
  /** How far the salt has closed in, 0 to 100: HOLE % lower, more drag. */
  tightPct: number;
  /** How much the salt has washed out in water-based mud, 0 to 100. */
  washoutPct: number;
}

export function newSalt(): SaltState {
  return { tightPct: 0, washoutPct: 0 };
}

/** The deepest open salt, ft TVD, or null when no salt is open below the shoe. */
export function openSaltFt(well: WellSpec, shoeFt: number, deepestOpenFt: number): number | null {
  let deepest: number | null = null;
  for (const l of well.layers) {
    if (l.rock !== 'salt' || l.baseFt <= shoeFt || l.topFt >= deepestOpenFt) continue;
    deepest = Math.max(deepest ?? 0, Math.min(l.baseFt, deepestOpenFt));
  }
  return deepest;
}

/**
 * The mud weight that holds salt still at a temperature, ppg:
 *   holdPpg = 14.5 + 0.02 x (T_salt - 200)
 * (hotter salt flows more easily, so it takes heavier mud).
 */
export function saltHoldPpg(saltF: number): number {
  return tuning.holdPpgAt200F + tuning.holdPpgPerF * (saltF - 200);
}

/**
 * Creep, % of the hole closed per hour: 2% an hour for every ppg the mud
 * is under the hold weight, nothing when it is at or over it.
 */
export function creepPctPerHour(holdPpg: number, mudPpg: number): number {
  return tuning.creepPctPerHourPerPpg * Math.max(0, holdPpg - mudPpg);
}

/** One step of salt: creep against reaming, washout from drilling in water-based mud; casing over it ends both. */
export function updateSalt(
  salt: SaltState,
  well: WellSpec,
  p: { shoeFt: number; deepestOpenFt: number; gradientPer100Ft: number; mudPpg: number; rpm: number; gpm: number; hours: number; saltDrilledFt: number; oilMud: boolean },
): void {
  const base = openSaltFt(well, p.shoeFt, p.deepestOpenFt);
  if (base === null) {
    salt.tightPct = 0;
    salt.washoutPct = 0;
    return;
  }
  const creep = creepPctPerHour(saltHoldPpg(temperatureF(base, p.gradientPer100Ft)), p.mudPpg);
  const ream = p.rpm >= tuning.reamRpm && p.gpm > 0 ? tuning.reamPctPerHour : 0;
  salt.tightPct = Math.min(100, Math.max(0, salt.tightPct + (creep - ream) * p.hours));
  if (!p.oilMud && p.saltDrilledFt > 0) {
    salt.washoutPct = Math.min(100, salt.washoutPct + (tuning.washoutPctPer100Ft * p.saltDrilledFt) / 100);
  }
}

/** Cleaning flow factor in washed-out salt: the annulus is wider there, so the mud moves slower. */
export function washoutFlowFactor(salt: SaltState): number {
  return 1 - salt.washoutPct / 200;
}

/** Poor-cement chance factor for the casing set over washed-out salt. */
export function washoutCementFactor(salt: SaltState): number {
  return 1 + salt.washoutPct / 50;
}

/** Drag from tight salt, percent over the free weight. */
export function saltDragPct(salt: SaltState): number {
  return tuning.dragPerTightPct * salt.tightPct;
}

/** True when the floorhand calls the salt tight as the crew picks up for a connection. */
export function tightOnConnection(salt: SaltState): boolean {
  return salt.tightPct > tuning.callTightPct;
}
