// The end-of-well report (plan v2.1, milestone 5): what the player gets when
// a well is handed over or lost, and what the share card draws.
//
// Pure: no DOM. It turns the finished tour (and, once the plan screen is in,
// the money settled by src/game/economy.ts) into plain numbers and string
// ids; src/ui/report.ts lays them out and src/ui/shareCard.ts draws them.

import { wallClock } from '../sim/clock';
import type { KickGrade, KickRecord } from '../sim/kill';
import { getWell, kickReport, spent, type LostReason, type TourState } from '../sim/tour';

/**
 * The money side of a finished well, as src/game/economy.ts settle() gives
 * it (agreed with the plan-screen thread, 17 Dec 2026). Null until the plan
 * screen lands: the report then shows the budget and what was spent.
 */
export interface Settlement {
  contract: 'daywork' | 'footage' | 'turnkey';
  parHours: number;
  hours: number;
  /** What Sundog is paid for the well, dollars. */
  fee: number;
  bonus: number;
  costs: { rig: number; bits: number; mud: number; casing: number; other: number };
  profit: number;
  reputation: { change: number; reasons: { id: string; change: number }[] };
}

/** How the well went, in one word: the report's chip and the share card's colour. */
export type Verdict = 'clean' | 'handedOver' | 'writeUp' | 'lost';

export interface ReportKick {
  n: number;
  kick: KickRecord;
  grade: KickGrade;
}

export interface WellReport {
  wellId: string;
  region: string;
  rig: string;
  verdict: Verdict;
  lostReason: LostReason | null;
  /** Calendar of the tour: where it started and where it ended. */
  started: { month: number; day: number; hour: number; minute: number };
  ended: { month: number; day: number; hour: number; minute: number };
  /** Rig hours on the well, and par (the hours an expert crew would need) when the plan sets one. */
  hours: number;
  parHours: number | null;
  /** Hours over (+) or under (-) par, or null with no par. */
  vsPar: number | null;
  depthFt: number;
  tdFt: number;
  /** Casing strings set on the way down (the surface casing was already in). */
  casingSet: number;
  bits: number;
  budget: number;
  spent: number;
  settlement: Settlement | null;
  kicks: ReportKick[];
  grades: Record<KickGrade, number>;
  maxGainBbl: number;
  maxCasingPsi: number;
  shutIns: number;
  /** Drilled with an assist on (milestone 6): a small mark on the report. */
  assisted: boolean;
  /** Depth against time for the drilling curve, if the tour kept a log. */
  log: { hours: number[]; depthFt: number[] } | null;
}

/** The tour fields the report reads that later milestones add. */
type Extras = {
  plan?: { parHours?: number };
  assisted?: boolean;
  log?: { seconds: number[]; depthFt: number[] };
};

/** Builds the report from a finished (or lost) tour. */
export function buildReport(tour: TourState, settlement: Settlement | null = null): WellReport {
  const well = getWell(tour.wellId);
  const extras = tour as TourState & Extras;
  const hours = tour.seconds / 3600;
  const parHours = settlement?.parHours ?? extras.plan?.parHours ?? null;
  const kicks = kickReport(tour).map((k, i) => ({ n: i + 1, ...k }));
  const grades: Record<KickGrade, number> = { good: 0, fair: 0, writeUp: 0 };
  for (const k of kicks) grades[k.grade] += 1;
  const vsPar = parHours === null ? null : hours - parHours;
  const start = well.start;
  const startClock = { month: start.month, day: start.day, hour: Math.floor(start.minute / 60), minute: start.minute % 60 };
  const log = extras.log && extras.log.seconds.length > 1
    ? { hours: extras.log.seconds.map((s) => s / 3600), depthFt: [...extras.log.depthFt] }
    : null;
  return {
    wellId: well.id,
    region: well.region,
    rig: well.rig,
    verdict: verdictOf(tour, grades, vsPar),
    lostReason: tour.lost?.reason ?? null,
    started: startClock,
    ended: wallClock(tour),
    hours,
    parHours,
    vsPar,
    depthFt: tour.holeDepthFt,
    tdFt: well.tdFt,
    casingSet: tour.casing.next,
    bits: tour.bit.count,
    budget: well.budget,
    spent: spent(tour),
    settlement,
    kicks,
    grades,
    maxGainBbl: tour.stats.maxGainBbl,
    maxCasingPsi: tour.stats.maxCasingPsi,
    shutIns: tour.stats.shutIns,
    assisted: extras.assisted === true,
    log,
  };
}

/**
 * Lost beats everything; a write-up kick marks the well; a well at or under
 * par (or with no par yet) and under budget with no write-up is clean.
 */
export function verdictOf(tour: TourState, grades: Record<KickGrade, number>, vsPar: number | null): Verdict {
  if (tour.lost) return 'lost';
  if (grades.writeUp > 0) return 'writeUp';
  const underBudget = spent(tour) <= getWell(tour.wellId).budget;
  if (underBudget && (vsPar === null || vsPar <= 0)) return 'clean';
  return 'handedOver';
}

/** The share card's file name: no player details, just the game, the well and the player's local date. */
export function shareFileName(report: WellReport, today: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const d = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  return `doghouse-${report.wellId.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${d}.png`;
}
