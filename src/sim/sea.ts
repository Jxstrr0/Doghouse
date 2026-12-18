// The sea at Grey Banks (docs/rules/GREYBANKS.md, sections 3 to 5): the wave
// height through the well, the three-day outlook, the weather limits of each
// operation, the semi-submersible's heave and what heave does to the bit and
// to the bottom of the hole. tour.ts reads it once the offshore rigs are in;
// the rigs' numbers are in src/data/tuning/sea.json, the region's sea in
// regions.json.
//
// The sea state is drawn per 6-hour block on its own seeded stream, each
// block carrying on from the one before (a first-order autoregressive draw
// on the log of the wave height, so storms last a day or two):
//   x_k  = persistence × x_(k−1) + √(1 − persistence²) × spread × N(0, 1)
//   Hs_k = monthMeanHsFt[month] × exp(x_k)
// x on its own is Normal(0, spread²) at every block, so the share of time a
// month spends over a limit is 1 − Φ(ln(limit / mean) / spread).
//
// The state keeps the blocks of the next three days already drawn, so the
// outlook can show them: the first day is the truth, the two after it are the
// truth blurred by a fixed draw and shown as a band. Each block draws its x
// and then its forecast blur, in that order, so the stream never depends on
// how often the outlook is looked at.
//
// Pure: no DOM, no clock, no Math.random.

import tuning from '../data/tuning/sea.json';
import { Rng } from './rng';

/** A region's sea (regions.json `sea`). */
export interface SeaClimate {
  /** Mean significant wave height, ft, January to December. */
  monthMeanHsFt: number[];
  /** Spread of the log of the wave height around the month's mean. */
  spread: number;
  /** How much of one block's sea carries into the next (0 to 1). */
  persistence: number;
}

/** The sea through a well, saved with the tour. */
export interface SeaState {
  /** The block now: whole blocks since midnight on the well's first day. */
  block: number;
  /** The block before's x, to ease from. */
  prevX: number;
  /** x for this block and the outlook's blocks after it (outlookBlocks + 1 long). */
  x: number[];
  /** Each of those blocks' forecast blur, a standard normal draw. */
  fc: number[];
}

/** The operations the sea can stop (sea.json `limitsFt`). */
export type SeaOperation = 'drill' | 'casing' | 'crane' | 'jack' | 'latch';

/** Rigs with sea limits; every other rig is on land. */
export type OffshoreRig = 'jackup' | 'semi';

const BLOCK_MINUTES = tuning.blockHours * 60;
const BLOCKS_A_DAY = 24 / tuning.blockHours;

/** The block a time falls in: whole blocks since midnight on the well's first day. */
export function blockAt(minutes: number): number {
  return Math.floor(minutes / BLOCK_MINUTES);
}

function nextX(x: number, climate: SeaClimate, rng: Rng): number {
  const p = climate.persistence;
  return p * x + Math.sqrt(1 - p * p) * climate.spread * rng.normal();
}

/** Draws one more block onto the end of the state. */
function drawBlock(state: SeaState, climate: SeaClimate, rng: Rng): void {
  const last = state.x[state.x.length - 1] ?? 0;
  state.x.push(nextX(last, climate, rng));
  state.fc.push(rng.normal());
}

/** The sea at the start of a well, with the outlook drawn ahead. */
export function newSea(climate: SeaClimate, minutes: number, rng: Rng): SeaState {
  const x0 = climate.spread * rng.normal();
  const state: SeaState = { block: blockAt(minutes), prevX: x0, x: [x0], fc: [rng.normal()] };
  while (state.x.length < tuning.outlookBlocks + 1) drawBlock(state, climate, rng);
  return state;
}

/** Moves the sea on to the block a time falls in, drawing new blocks onto the outlook. */
export function advanceSea(state: SeaState, climate: SeaClimate, minutes: number, rng: Rng): void {
  const target = blockAt(minutes);
  while (state.block < target) {
    state.prevX = state.x.shift() ?? state.prevX;
    state.fc.shift();
    state.block += 1;
    drawBlock(state, climate, rng);
  }
}

/** The month's mean wave height, ft (month 1 to 12). */
export function monthMeanHsFt(climate: SeaClimate, month: number): number {
  return climate.monthMeanHsFt[(month - 1 + 12) % 12] ?? 0;
}

/**
 * Significant wave height now, ft. It eases from the block before's over the
 * first blendHours of a block, so the sea never jumps.
 */
export function hsFt(state: SeaState, climate: SeaClimate, month: number, minutes: number): number {
  const into = minutes - state.block * BLOCK_MINUTES;
  const w = Math.max(0, Math.min(1, into / (tuning.blendHours * 60)));
  const x0 = state.x[0] ?? state.prevX;
  return monthMeanHsFt(climate, month) * Math.exp(state.prevX + (x0 - state.prevX) * w);
}

/** One block of the outlook, ft: the forecast's centre and its band. */
export interface OutlookBlock {
  /** Whole blocks since midnight on the well's first day. */
  block: number;
  centreFt: number;
  lowFt: number;
  highFt: number;
  /** True for the first day's blocks, which are the truth. */
  sure: boolean;
}

/**
 * The three-day outlook from this block on. The first sureBlocks are the
 * truth; after that each day's blocks are blurred by forecastSigma and shown
 * with a band of ± bandShare (rules page, section 3).
 */
export function outlook(state: SeaState, climate: SeaClimate, month: number): OutlookBlock[] {
  const mean = monthMeanHsFt(climate, month);
  const out: OutlookBlock[] = [];
  for (let i = 0; i < tuning.outlookBlocks; i++) {
    const truth = mean * Math.exp(state.x[i] ?? 0);
    if (i < tuning.sureBlocks) {
      out.push({ block: state.block + i, centreFt: truth, lowFt: truth, highFt: truth, sure: true });
      continue;
    }
    const day = Math.min(tuning.forecastSigma.length, Math.floor(i / BLOCKS_A_DAY)) - 1;
    const sigma = tuning.forecastSigma[day] ?? 0;
    const band = tuning.bandShare[day] ?? 0;
    const centre = truth * Math.exp(sigma * (state.fc[i] ?? 0));
    out.push({ block: state.block + i, centreFt: centre, lowFt: centre * (1 - band), highFt: centre * (1 + band), sure: false });
  }
  return out;
}

/** The wave height an operation is allowed up to on a rig, ft (null: the sea doesn't stop it). */
export function limitFt(rig: string, op: SeaOperation): number | null {
  const rigLimits = (tuning.limitsFt as Record<string, Record<SeaOperation, number | null>>)[rig];
  return rigLimits?.[op] ?? null;
}

/** True when the sea lets an operation go ahead. Land rigs are never stopped. */
export function seaAllows(rig: string, op: SeaOperation, hs: number): boolean {
  const limit = limitFt(rig, op);
  return limit === null || hs <= limit;
}

/** The standard normal's cumulative share, Φ(z) (Abramowitz and Stegun 7.1.26, good to 1.5e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(z)) / Math.SQRT2);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/**
 * The share of a month's time over a limit: 1 − Φ(ln(limit / mean) / spread).
 * The footage and turnkey prices allow for it (rules page, section 4).
 */
export function shareOver(climate: SeaClimate, month: number, limit: number | null): number {
  if (limit === null) return 0;
  const mean = monthMeanHsFt(climate, month);
  if (mean <= 0) return 0;
  return 1 - normalCdf(Math.log(limit / mean) / climate.spread);
}

/**
 * Hours a jackup waits for its move: from a sea drawn fresh for the month,
 * the hours until jackHoldHours in a row sit under the jacking limit, at
 * most jackMaxHours (rules page, section 4).
 */
export function jackWaitHours(climate: SeaClimate, month: number, rng: Rng, maxHours = tuning.jackMaxHours): number {
  const limit = limitFt('jackup', 'jack');
  if (limit === null) return 0;
  const need = Math.ceil(tuning.jackHoldHours / tuning.blockHours);
  const mean = monthMeanHsFt(climate, month);
  let x = climate.spread * rng.normal();
  let calm = 0;
  for (let block = 0; block * tuning.blockHours < maxHours; block++) {
    calm = mean * Math.exp(x) <= limit ? calm + 1 : 0;
    if (calm >= need) return (block + 1 - need) * tuning.blockHours;
    x = nextX(x, climate, rng);
  }
  return maxHours;
}

const expectedJack = new Map<string, number>();

/**
 * The wait to jack up a month should expect, hours: the mean of 200 fixed
 * draws (the same every time, so the plan screen shows a steady number).
 */
export function expectedJackHours(climate: SeaClimate, month: number): number {
  const key = `${month}:${climate.monthMeanHsFt.join(',')}:${climate.spread}:${climate.persistence}`;
  const known = expectedJack.get(key);
  if (known !== undefined) return known;
  let sum = 0;
  for (let i = 0; i < 200; i++) sum += jackWaitHours(climate, month, Rng.fromSeed(`expect:${i}`));
  const hours = sum / 200;
  expectedJack.set(key, hours);
  return hours;
}

/** The rig's heave, crest to trough, ft: only the semi-submersible floats. */
export function heaveFt(rig: string, hs: number): number {
  return rig === 'semi' ? tuning.raoHeave * hs : 0;
}

/** How far weight on bit swings either way with the heave compensator working, klb. */
export function wobSwingKlb(heave: number): number {
  return tuning.compResidualKlbPerFt * heave;
}

/** How much faster the bit wears in a heave: 1 + heaveWearPerFt × heave. */
export function heaveWearFactor(heave: number): number {
  return 1 + tuning.heaveWearPerFt * heave;
}

/** The string's top speed in the slips as the rig heaves, ft/min: π × heave / period × 60. */
export function heavePipeSpeed(heave: number): number {
  return ((Math.PI * heave) / tuning.heavePeriodS) * 60;
}

/**
 * The surge and swab on bottom with the string in the slips, psi either way
 * (rules page, section 5):
 *   surgeK × MW × pipe speed × MD / 1000 / (hole − pipe OD)
 */
export function surgeAmplitudePsi(mudPpg: number, heave: number, depthFt: number, holeIn: number, pipeOdIn: number): number {
  const gap = Math.max(0.5, holeIn - pipeOdIn);
  return (tuning.surgeK * mudPpg * heavePipeSpeed(heave) * depthFt) / 1000 / gap;
}

/** The surge at a moment: the amplitude on the heave's cycle (positive pushes down, negative swabs). */
export function surgeAt(amplitudePsi: number, seconds: number): number {
  return amplitudePsi * Math.sin((2 * Math.PI * seconds) / tuning.heavePeriodS);
}

// ---------------------------------------------------------------- the tour
// What the tour asks of the sea (milestone 11): the weather waits, the crane
// lifts and the price of the weather.

/** Casing can come aboard and be run: the crane's limit and the casing limit both hold. */
export function casingAllowed(rig: string, hs: number): boolean {
  return seaAllows(rig, 'crane', hs) && seaAllows(rig, 'casing', hs);
}

/** The lowest of the limits casing needs, ft (null: the sea never stops it). */
export function casingLimitFt(rig: string): number | null {
  const limits = [limitFt(rig, 'crane'), limitFt(rig, 'casing')].filter((x): x is number => x !== null);
  return limits.length > 0 ? Math.min(...limits) : null;
}

/** A crane lift's incident multiplier in a sea of hs ft (rules page, section 4). */
export function craneFactor(hs: number): number {
  return 1 + Math.max(0, hs) / tuning.craneSeaFt;
}

/**
 * The share of a well's time the weather should take, for the footage and
 * turnkey prices: the month's share over the limit of the rig's pricing
 * operation, times how much of the well that operation is (rules page,
 * section 4). 0 for a land rig.
 */
export function expectedWeatherShare(rig: string, climate: SeaClimate, month: number): number {
  const p = (tuning.pricing as Record<string, { op: SeaOperation; exposure: number }>)[rig];
  if (!p) return 0;
  return shareOver(climate, month, limitFt(rig, p.op)) * p.exposure;
}

/**
 * Hours until the outlook's centre first sits at or under a limit, from the
 * start of this block (null if not inside the three days). Used by the
 * radio to say how long a wait might be: the forecast, not the truth.
 */
export function hoursUntilUnder(blocks: readonly OutlookBlock[], limit: number): number | null {
  const i = blocks.findIndex((b) => b.centreFt <= limit);
  return i < 0 ? null : i * tuning.blockHours;
}
