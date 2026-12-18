// Drilling rate, bit wear, standpipe pressure and the other readings that
// come from how hard the driller pushes the bit.
// Pure: no DOM, no clock, no Math.random.

import tuning from '../data/tuning/drilling.json';
import { ROCKS, type BitType, type RockType } from './data';
import { annulusCapacityBblPerFt } from './well';

/**
 * Drilling rate in ft/hr (the plan's simplified model, tuned so Kick's
 * numbers come back):
 *   ROP = R_rock x (WOB/40)^1.0 x (RPM/180)^0.6 x f_bit x f_wear
 *         x e^(-0.0003 x overbalance psi) x f_clean / hard
 */
export function ropFtPerHr(p: {
  rock: RockType;
  bit: BitType;
  wobKlb: number;
  rpm: number;
  /** Bit life, 0 to 100. */
  bitLifePct: number;
  /** Wellbore pressure over the rock's pore pressure, psi (0 if under). */
  overbalancePsi: number;
  /** Hole condition, 0 to 100. */
  holePct: number;
  /** The layer's hardness factor (Coldspring's deep dolomite), 1 if not hard. */
  hard?: number | undefined;
}): number {
  const t = tuning.rop;
  if (p.wobKlb <= 0 || p.rpm <= 0) return 0;
  const rock = ROCKS[p.rock];
  const fBit = p.bit === 'pdc' ? 1 : rock.triconeFactor;
  const life = clamp(p.bitLifePct, 0, 100) / 100;
  const fWear = t.wornBitFactor + (1 - t.wornBitFactor) * life;
  const fOver = Math.exp(-t.overbalanceDecay * Math.max(0, p.overbalancePsi));
  const fClean = cleanFactor(p.holePct);
  return (
    rock.rPdc *
    Math.pow(p.wobKlb / t.refWobKlb, t.wobExponent) *
    Math.pow(p.rpm / t.refRpm, t.rpmExponent) *
    fBit *
    fWear *
    fOver *
    fClean /
    Math.max(1, p.hard ?? 1)
  );
}

/** A clean hole drills at full speed; below 70% it slows down to 0.6 at 0%. */
export function cleanFactor(holePct: number): number {
  const { cleanHoleAbovePct, dirtyHoleFactor } = tuning.rop;
  if (holePct >= cleanHoleAbovePct) return 1;
  const x = clamp(holePct, 0, cleanHoleAbovePct) / cleanHoleAbovePct;
  return dirtyHoleFactor + (1 - dirtyHoleFactor) * x;
}

/**
 * Bit life lost (percent) drilling `feet` of a rock. A PDC in dolomite
 * spinning fast with light weight bounces and chips: an extra 1% per 10 ft.
 */
export function bitWearPct(p: {
  rock: RockType;
  bit: BitType;
  wobKlb: number;
  rpm: number;
  feet: number;
  /** Bounce damage scale: the autodriller holds the weight steady (src/sim/kit.ts). */
  bounceScale?: number;
  /** The layer's hardness factor, 1 if not hard. */
  hard?: number | undefined;
}): number {
  const b = tuning.bit;
  // Hard rock wears a PDC `hard` times as fast; a tricone's rolling cones
  // take it better, feeling only hardTriconeWearShare of the extra wear.
  const hard = Math.max(1, p.hard ?? 1);
  const hardWear = p.bit === 'tricone' ? 1 + (hard - 1) * b.hardTriconeWearShare : hard;
  let wear = (ROCKS[p.rock].wearPer100Ft * p.feet * hardWear) / 100;
  if (p.bit === 'pdc' && p.rock === b.bounceRock && p.rpm > b.bounceRpm && p.wobKlb < b.bounceWobKlb) {
    wear += ((p.bounceScale ?? 1) * b.bouncePctPer10Ft * p.feet) / 10;
  }
  return wear;
}

/** True when the PDC is bouncing on hard rock (for the radio and the BIT lamp). */
export function isBitBouncing(p: { rock: RockType; bit: BitType; wobKlb: number; rpm: number }): boolean {
  const b = tuning.bit;
  return p.bit === 'pdc' && p.rock === b.bounceRock && p.rpm > b.bounceRpm && p.wobKlb < b.bounceWobKlb;
}

/** The hole and pipe sizes a reading needs (from the rig). */
export interface HoleGeometry {
  holeIn: number;
  pipeOdIn: number;
}

/**
 * Annular velocity, ft/min: how fast mud rises past the pipe.
 *   AV = 24.5 x Q / (Dhole^2 - Dpipe^2)
 */
export function annularVelocityFtMin(gpm: number, g: HoleGeometry): number {
  return (tuning.hole.annularVelocityFactor * gpm) / (g.holeIn ** 2 - g.pipeOdIn ** 2);
}

/** Mud volume in the annulus from bit to surface, bbl. */
export function annulusBbl(depthFt: number, g: HoleGeometry): number {
  return annulusCapacityBblPerFt(g.holeIn, g.pipeOdIn) * depthFt;
}

/** Bottom-hole temperature, °F, from the region's gradient (°F per 100 ft). */
export function temperatureF(depthFt: number, gradientPer100Ft: number): number {
  return tuning.temperature.surfaceF + (gradientPer100Ft * depthFt) / 100;
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}
