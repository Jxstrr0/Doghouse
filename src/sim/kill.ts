// Well control after the shut-in (plan v2): the slow circulating rate, the
// kill sheet, and the two kill methods with their drillpipe schedule.
//
// The kill sheet is filled in automatically once the shut-in pressures have
// settled (plan v2: automatic up to Driller rank). From Senior driller the
// driller works out four of its lines and checkSheet marks them. The driller runs the kill
// with the faders: pumps at the kill rate, the choke holding the drillpipe
// gauge on the schedule. Which method is being run is read from the mud:
//
//   - Wait and weight: the pits are mixed to kill weight first, then one
//     circulation. Drillpipe pressure falls in a straight line from ICP to
//     FCP while kill mud goes down the string, then holds at FCP until kill
//     mud is back at surface.
//   - Driller's method: pump straight away with the old mud, holding ICP for
//     a whole circulation to get the kick out; then weight up and run a
//     second circulation on the same schedule as wait and weight.
//
// Pure: no DOM, no clock, no Math.random. Nothing here reads the tour state;
// tour.ts hands in what each function needs.

import tuning from '../data/tuning/well.json';
import { annularLossPsi, bitLossPsi, fcpPsi, icpPsi, killMudPpg, maaspPsi, mixedKillMudPpg, stringLossPsi, strokesFor } from './well';

/** The pump rate the crew records slow circulating pressures at, gpm. */
export function slowRateGpm(): number {
  return tuning.kill.scrSpm * tuning.geometry.pumpBblPerStroke * 42;
}

/**
 * The slow circulating rate pressure (P_SCR): what the standpipe reads at
 * the kill rate with the well open, psi. Friction down the string, across
 * the bit and up the annulus.
 */
export function slowRatePsi(mudPpg: number, depthFt: number): number {
  const gpm = slowRateGpm();
  return stringLossPsi(mudPpg, gpm, depthFt) + bitLossPsi(mudPpg, gpm) + annularLossPsi(mudPpg, gpm, depthFt);
}

/** A slow circulating rate the crew took: the pressure, and the mud and depth it was taken at. */
export interface SlowRate {
  psi: number;
  mudPpg: number;
  depthFt: number;
}

/** Takes a slow circulating rate now. */
export function takeSlowRate(mudPpg: number, depthFt: number): SlowRate {
  return { psi: slowRatePsi(mudPpg, depthFt), mudPpg, depthFt };
}

/** True once the last slow rate is stale: 500 ft drilled since, or the mud changed by 0.2 ppg. */
export function slowRateDue(last: SlowRate, mudPpg: number, depthFt: number): boolean {
  const k = tuning.kill;
  return depthFt - last.depthFt >= k.retakeEveryFt || Math.abs(mudPpg - last.mudPpg) >= k.retakeMudPpg;
}

/** The kill sheet, as the toolpush fills it in once the pressures settle. */
export interface KillSheet {
  atSeconds: number;
  depthFt: number;
  sidppPsi: number;
  sicpPsi: number;
  /** Kick size: the pit gain at shut-in, bbl. */
  gainBbl: number;
  /** The mud in the string when it kicked, ppg. */
  mudPpg: number;
  /** Kill mud weight as worked out, ppg. */
  killPpg: number;
  /** Kill mud as mixed: rounded up to the next 0.1 ppg. */
  mixPpg: number;
  scrSpm: number;
  scrPsi: number;
  /** Depth the slow rate was taken at, ft (it can be a little shallower than the bit). */
  scrDepthFt: number;
  icpPsi: number;
  fcpPsi: number;
  strokesToBit: number;
  /** Strokes from the bit back up to surface. */
  strokesBitToSurface: number;
  /** MAASP with the mud in the hole now, and with kill mud, psi. */
  maaspPsi: number;
  maaspKillPsi: number;
}

export function makeKillSheet(p: {
  atSeconds: number;
  depthFt: number;
  sidppPsi: number;
  sicpPsi: number;
  gainBbl: number;
  mudPpg: number;
  scr: SlowRate;
  stringBbl: number;
  annulusBbl: number;
  shoeFt: number;
  shoePpg: number;
}): KillSheet {
  const killPpg = killMudPpg(p.mudPpg, p.sidppPsi, p.depthFt);
  const mixPpg = mixedKillMudPpg(killPpg);
  return {
    atSeconds: p.atSeconds,
    depthFt: p.depthFt,
    sidppPsi: p.sidppPsi,
    sicpPsi: p.sicpPsi,
    gainBbl: p.gainBbl,
    mudPpg: p.mudPpg,
    killPpg,
    mixPpg,
    scrSpm: tuning.kill.scrSpm,
    scrPsi: p.scr.psi,
    scrDepthFt: p.scr.depthFt,
    icpPsi: icpPsi(p.sidppPsi, p.scr.psi),
    fcpPsi: fcpPsi(p.scr.psi, mixPpg, p.mudPpg),
    strokesToBit: strokesFor(p.stringBbl),
    strokesBitToSurface: strokesFor(p.annulusBbl),
    maaspPsi: maaspPsi(p.shoePpg, p.mudPpg, p.shoeFt),
    maaspKillPsi: maaspPsi(p.shoePpg, mixPpg, p.shoeFt),
  };
}

/** The four lines the driller works out on their own kill sheet (Senior driller and up). */
export const SHEET_LINES = ['kmw', 'icp', 'fcp', 'toBit'] as const;
export type SheetLine = (typeof SHEET_LINES)[number];

/** What the driller wrote on each line, in oilfield units (ppg, psi, psi, strokes); null for a blank line. */
export type SheetEntries = Record<SheetLine, number | null>;

/** Each line checked against the toolpush's working: true when it passes. A blank line fails. */
export type SheetMarks = Record<SheetLine, boolean>;

/**
 * Checks the driller's kill sheet against the toolpush's (rules page,
 * section 6). The same formulas as makeKillSheet, with room for working
 * from the rounded numbers the sheet shows:
 *   kill mud = MW + SIDPP / (0.052 x TVD), mixed rounded up;
 *   ICP = SIDPP + P_SCR;  FCP = P_SCR x KMW / MW;
 *   strokes to the bit = string volume / pump output.
 */
export function checkSheet(sheet: KillSheet, entries: SheetEntries): SheetMarks {
  const c = tuning.kill.sheetCheck;
  const near = (value: number | null, right: number, share: number, least: number): boolean =>
    value !== null && Number.isFinite(value) && Math.abs(value - right) <= Math.max(least, Math.abs(right) * share);
  const kmw = entries.kmw;
  return {
    kmw: kmw !== null && Number.isFinite(kmw) && kmw >= sheet.killPpg - c.kmwUnderPpg && kmw <= sheet.mixPpg + c.kmwOverPpg,
    icp: near(entries.icp, sheet.icpPsi, c.psiShare, c.psiMin),
    fcp: near(entries.fcp, sheet.fcpPsi, c.psiShare, c.psiMin),
    toBit: near(entries.toBit, sheet.strokesToBit, c.strokesShare, c.strokesMin),
  };
}

export type KillMethod = 'waitWeight' | 'drillers';
/**
 * circulating: pumping on the schedule. weightUp: the driller's method
 * between circulations. check: kill mud is round, stop and read the
 * pressures. dead: both gauges read nothing.
 */
export type KillPhase = 'circulating' | 'weightUp' | 'check' | 'dead';

export interface Kill {
  method: KillMethod;
  /** 1, or 2 for the driller's method's second circulation. */
  circulation: 1 | 2;
  phase: KillPhase;
  /** Pump strokes since this circulation started. */
  strokes: number;
  startedAt: number;
  /** When the toolpush last coached on the radio, game seconds. */
  coachedAt: number;
}

/** True if the pits hold kill-weight mud (within a hair). */
export function atKillWeight(sheet: KillSheet, pitPpg: number): boolean {
  return pitPpg >= sheet.mixPpg - tuning.kill.weightTolerancePpg;
}

/** The pumps came on, shut in, with a kill sheet up: which method is this? */
export function startKill(sheet: KillSheet, pitPpg: number, atSeconds: number): Kill {
  return {
    method: atKillWeight(sheet, pitPpg) ? 'waitWeight' : 'drillers',
    circulation: 1,
    phase: 'circulating',
    strokes: 0,
    startedAt: atSeconds,
    coachedAt: atSeconds,
  };
}

/** True while kill-weight mud is what's going down (wait and weight, or the second circulation). */
function killMudCirculation(kill: Kill): boolean {
  return kill.method === 'waitWeight' || kill.circulation === 2;
}

/**
 * The drillpipe pressure to hold, psi, or null when nothing is being
 * circulated on a schedule.
 *   Kill mud going down: ICP falling in a straight line to FCP over the
 *   strokes to the bit, then FCP.
 *   Driller's first circulation (and pumping between circulations): ICP.
 */
export function scheduleTargetPsi(sheet: KillSheet, kill: Kill): number | null {
  if (kill.phase === 'check' || kill.phase === 'dead') return null;
  if (!killMudCirculation(kill) || kill.phase === 'weightUp') return sheet.icpPsi;
  const share = Math.min(1, kill.strokes / Math.max(1, sheet.strokesToBit));
  return sheet.icpPsi + (sheet.fcpPsi - sheet.icpPsi) * share;
}

/** What happened to the kill this step, for the radio. */
export type KillEvent = 'killMudAtBit' | 'kickOut' | 'secondCirculation' | 'killMudAtSurface';

/**
 * Moves the kill on by what was pumped this step. Returns what happened,
 * so the toolpush can say so.
 */
export function advanceKill(kill: Kill, sheet: KillSheet, pumpedBbl: number, pitPpg: number): KillEvent[] {
  const events: KillEvent[] = [];
  if (pumpedBbl <= 0 || kill.phase === 'dead') return events;
  // Driller's method: the second circulation starts when kill mud goes down.
  if (kill.phase === 'weightUp' && atKillWeight(sheet, pitPpg)) {
    kill.circulation = 2;
    kill.phase = 'circulating';
    kill.strokes = 0;
    events.push('secondCirculation');
  }
  if (kill.phase !== 'circulating' && kill.phase !== 'weightUp') return events;
  const before = kill.strokes;
  kill.strokes += strokesFor(pumpedBbl);
  if (kill.phase === 'weightUp') return events;
  const toBit = sheet.strokesToBit;
  const round = toBit + sheet.strokesBitToSurface;
  if (killMudCirculation(kill) && before < toBit && kill.strokes >= toBit) events.push('killMudAtBit');
  if (before < round && kill.strokes >= round) {
    if (killMudCirculation(kill)) {
      kill.phase = 'check';
      events.push('killMudAtSurface');
    } else {
      kill.phase = 'weightUp';
      events.push('kickOut');
    }
  }
  return events;
}

/** One kick, from shut-in to opening up, for the kick report and scoring. */
export interface KickRecord {
  shutInAt: number;
  /** Pit gain when the well was shut in, bbl. */
  sizeBbl: number;
  sidppPsi: number;
  sicpPsi: number;
  /** Highest casing pressure while shut in, psi, against the lowest MAASP meanwhile. */
  maxCasingPsi: number;
  maaspPsi: number;
  method: KillMethod | null;
  deadAt: number | null;
  openedAt: number | null;
  /** Opened up with pressure still on it. */
  openedLive: boolean;
}

export type KickGrade = 'good' | 'fair' | 'writeUp';

/**
 * Plan v2's scoring: a kick under 10 bbl at shut-in, held under MAASP and
 * killed is good; over 25 bbl, past MAASP, or opened up live is a write-up.
 */
export function kickGrade(kick: KickRecord): KickGrade {
  const k = tuning.kill;
  if (kick.sizeBbl > k.writeUpGainBbl || kick.maxCasingPsi > kick.maaspPsi || kick.openedLive) return 'writeUp';
  if (kick.sizeBbl < k.goodGainBbl && kick.deadAt !== null) return 'good';
  return 'fair';
}
