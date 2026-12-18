// Frostbank and the Arctic winter rig (docs/rules/FROSTBANK.md): the frozen
// ground's temperature, the ice-road season clock, permafrost thaw and the
// mud chiller, gas hydrates, hydrate plugs in the choke, cold-gelled mud and
// the cold on the crew. These are the formulas; tour.ts uses them once the
// Arctic rig is in. Numbers in src/data/tuning/arctic.json.
//
// Days are days of the year (1 = 1 January, no leap years in the game).
//
// Pure: no DOM, no clock, no Math.random.

import tuning from '../data/tuning/arctic.json';
import type { Rng } from './rng';

// ---------------------------------------------------------------- the ground

/**
 * Temperature in and under the permafrost, °F (rules page, section 1):
 *   in it:    groundF + (32 − groundF) × TVD / base
 *   below it: 32 + gradient × (TVD − base) / 100
 */
export function permafrostTempF(tvdFt: number, groundF: number, baseFt: number, gradientPer100Ft: number): number {
  if (tvdFt <= baseFt) return groundF + ((32 - groundF) * Math.max(0, tvdFt)) / baseFt;
  return 32 + (gradientPer100Ft * (tvdFt - baseFt)) / 100;
}

// ------------------------------------------------------- the season clock

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Day of the year from a month (1 to 12) and day of the month. */
export function dayOfYear(month: number, day: number): number {
  let n = day;
  for (let m = 1; m < month; m++) n += MONTH_DAYS[m - 1] ?? 30;
  return n;
}

/** A day of the year back into a month and day. */
export function monthDay(doy: number): { month: number; day: number } {
  let left = Math.max(1, Math.round(doy));
  for (let m = 1; m <= 12; m++) {
    const len = MONTH_DAYS[m - 1] ?? 30;
    if (left <= len) return { month: m, day: left };
    left -= len;
  }
  return { month: 12, day: 31 };
}

/** One winter's ice road: the days it opens and goes soft. */
export interface Season {
  openDay: number;
  softDay: number;
}

function seasonShift(rng: Rng): number {
  const c = tuning.seasonClampDays;
  return Math.max(-c, Math.min(c, rng.normal() * tuning.seasonSpreadDays));
}

/** The true season for a well, drawn on its own stream (rules page, section 3). */
export function drawSeason(rng: Rng): Season {
  const open = tuning.seasonOpenDay + seasonShift(rng);
  const soft = tuning.seasonSoftDay + seasonShift(rng);
  return { openDay: open, softDay: soft };
}

/** The season the plan screen shows: the forecast dates. */
export function forecastSeason(): Season {
  return { openDay: tuning.seasonOpenDay, softDay: tuning.seasonSoftDay };
}

/** The last day the well can work: the road's soft day less the days to get the rig out. */
export function deadlineDay(season: Season): number {
  return season.softDay - tuning.rigOffDays;
}

/**
 * The day a job board offer starts (rules page, section 3): forecast days
 * left of slackMin to slackMax times par, never before the road opens.
 */
export function drawStartDay(parDays: number, rng: Rng): number {
  const forecast = forecastSeason();
  const left = rng.range(tuning.slackMin, tuning.slackMax) * parDays;
  return Math.max(forecast.openDay, deadlineDay(forecast) - left);
}

/** Days left before the deadline on a day of the year (negative once it has passed). */
export function daysLeft(season: Season, doy: number): number {
  return deadlineDay(season) - doy;
}

/** True from warnDays before the true soft day: the radio says the road is softening. */
export function roadSoftening(season: Season, doy: number): boolean {
  return doy >= season.softDay - tuning.warnDays;
}

/** True once the road has gone soft for this well: the rig must come out. */
export function roadGone(season: Season, doy: number): boolean {
  return doy >= deadlineDay(season);
}

// --------------------------------------------------------------- permafrost

/** Permafrost thaw, % an hour, for a flowline temperature: thawPctPerHourPerF × (T − 32). */
export function thawPctPerHour(mudF: number): number {
  return tuning.thawPctPerHourPerF * Math.max(0, mudF - 32);
}

/** Thaw's effect on the annular velocity in the permafrost: 1 − thaw / 200. */
export function thawVelocityFactor(thawPct: number): number {
  return 1 - Math.min(100, Math.max(0, thawPct)) / 200;
}

/** Thaw's effect on the surface casing's poor-cement chance: 1 + thaw / cementPerPct. */
export function thawCementFactor(thawPct: number): number {
  return 1 + Math.max(0, thawPct) / tuning.cementPerPct;
}

/** True once the ground under the cellar settles and the substructure needs re-levelling. */
export function groundSettles(thawPct: number): boolean {
  return thawPct >= tuning.settleAtPct;
}

/**
 * The flowline temperature moving toward its target over a step, °F. With
 * the chiller on the target is chilledF, reached (95%) over chillLagMinutes.
 */
export function chillToward(mudF: number, targetF: number, minutes: number): number {
  const tau = tuning.chillLagMinutes / 3;
  return targetF + (mudF - targetF) * Math.exp(-Math.max(0, minutes) / tau);
}

// ----------------------------------------------------------------- hydrates

/** The warmest a hydrate stays stable at a pressure, °F: hydrateBaseF + hydrateFPerPsi × (BHP − 500). */
export function hydrateStableF(bhpPsi: number): number {
  return tuning.hydrateBaseF + tuning.hydrateFPerPsi * (bhpPsi - tuning.hydrateBasePsi);
}

/**
 * Gas off an open hydrate layer's wall, surface bbl an hour: wallGasBblPerHourPerF
 * for each °F the mud is warmer than the hydrate's stable temperature.
 */
export function hydrateWallGasBblPerHour(mudF: number, bhpPsi: number): number {
  return tuning.wallGasBblPerHourPerF * Math.max(0, mudF - hydrateStableF(bhpPsi));
}

/** Gas from drilling up a hydrate layer, surface bbl: cuttingsGasBblPerFt for each ft drilled in it. */
export function hydrateCuttingsGasBbl(feet: number): number {
  return tuning.cuttingsGasBblPerFt * Math.max(0, feet);
}

/**
 * The choke's hydrate plug after a step, % of its opening lost (0 to 100):
 * growing while gas passes the choke in air under 32 °F, cleared while glycol
 * goes in (rules page, section 5).
 */
export function chokePlugPct(plugPct: number, minutes: number, gasAtChoke: boolean, airF: number, heatedChoke: boolean, glycol: boolean): number {
  if (glycol) return Math.max(0, plugPct - (100 * minutes) / tuning.glycolMinutes);
  if (!gasAtChoke || airF >= 32) return plugPct;
  const rate = tuning.plugPctPerMin * (heatedChoke ? tuning.heatedChokeFactor : 1);
  return Math.min(100, plugPct + rate * minutes);
}

/** How far the choke really opens with a plug: the asked-for opening × (1 − plug / 100). */
export function pluggedOpening(open: number, plugPct: number): number {
  return open * (1 - Math.min(100, Math.max(0, plugPct)) / 100);
}

// ------------------------------------------------------ cold starts, the cold

/**
 * The gel to break when the pumps start, psi on bottom (rules page, section 6):
 *   gelPsiPer1000Ft × MD / 1000 × min(1, off / gelFullMinutes) × (1 + max(0, 32 − air) / gelColdPerF)
 */
export function gelPsi(depthFt: number, offMinutes: number, airF: number): number {
  const set = Math.min(1, Math.max(0, offMinutes) / tuning.gelFullMinutes);
  const cold = 1 + Math.max(0, 32 - airF) / tuning.gelColdPerF;
  return ((tuning.gelPsiPer1000Ft * depthFt) / 1000) * set * cold;
}

/**
 * What is left of the gel's push once the pumps have moved some mud: it fades
 * in a straight line over one string volume, and a slow start halves it.
 */
export function gelLeftPsi(fullPsi: number, stringVolumesPumped: number, slowStart: boolean): number {
  const left = fullPsi * Math.max(0, 1 - stringVolumesPumped);
  return slowStart ? left / 2 : left;
}

/**
 * Whether a pump start still counts as slow: it was slow so far, and in its
 * first slowStartMinutes the pumps stay at or under slowStartShare of the rate.
 */
export function startStillSlow(wasSlow: boolean, pumpShare: number, minutesSinceStart: number): boolean {
  return wasSlow && (minutesSinceStart > tuning.slowStartMinutes || pumpShare <= tuning.slowStartShare);
}

/** The cold's incident multiplier on a crew task outside the enclosure. */
export function coldFactor(airF: number, outside: boolean): number {
  return outside && airF < tuning.coldBelowF ? tuning.cold : 1;
}
