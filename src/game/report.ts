// The end-of-well report (plan v2.1, milestone 5): what the player gets when
// a well is handed over or lost, and what the share card draws.
//
// Pure: no DOM. It turns the finished tour and the money settled by
// src/game/economy.ts into plain numbers and string ids; src/ui/report.ts
// lays them out and src/ui/shareCard.ts draws them.

import { wallClock } from '../sim/clock';
import type { Incident } from '../sim/incidents';
import type { KickGrade, KickRecord } from '../sim/kill';
import { getWell, inZonePct, kickReport, spent, type LostReason, type TourState } from '../sim/tour';
import { parFor } from '../sim/plan';
import type { Settlement } from './economy';

export type { Settlement };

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
  /** Rig hours on the well, and par (the hours an expert crew would need for the plan). */
  hours: number;
  parHours: number;
  /** Hours over (+) or under (-) par. */
  vsPar: number;
  depthFt: number;
  tdFt: number;
  /** Casing strings set on the way down (the surface casing was already in). */
  casingSet: number;
  bits: number;
  /** The plan's budget (the operator's on daywork, the fee at TD otherwise) and the well's cost. */
  budget: number;
  spent: number;
  settlement: Settlement;
  kicks: ReportKick[];
  grades: Record<KickGrade, number>;
  maxGainBbl: number;
  maxCasingPsi: number;
  shutIns: number;
  /** Drilled with an assist on (milestone 6): a small mark on the report. */
  assisted: boolean;
  /** A horizontal well: the share of its lateral drilled in the target zone, % (null otherwise; left out on reports made before it). */
  inZonePct?: number | null;
  /** The crew's incidents this tour, in order (milestone 6, src/sim/crew.ts). */
  incidents: Incident[];
  /**
   * The drilling curve: depth against hours as the tour logged it (null with
   * fewer than two points, as on a tour saved before the log), and par's.
   */
  log: { hours: number[]; depthFt: number[] } | null;
  par: { hours: number[]; depthFt: number[] };
}

/** Builds the report from a finished (or lost) tour. */
export function buildReport(tour: TourState, settlement: Settlement): WellReport {
  const well = getWell(tour.wellId);
  const hours = tour.seconds / 3600;
  const parHours = settlement.parHours;
  const kicks = kickReport(tour).map((k, i) => ({ n: i + 1, ...k }));
  const grades: Record<KickGrade, number> = { good: 0, fair: 0, writeUp: 0 };
  for (const k of kicks) grades[k.grade] += 1;
  const vsPar = hours - parHours;
  const start = well.start;
  const startClock = { month: start.month, day: start.day, hour: Math.floor(start.minute / 60), minute: start.minute % 60 };
  const log =
    tour.log.seconds.length > 1 ? { hours: tour.log.seconds.map((s) => s / 3600), depthFt: [...tour.log.depthFt] } : null;
  // Par's curve for the plan the well was drilled on (src/sim/plan.ts).
  const parCurve = parFor(well, tour.plan).curve;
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
    budget: tour.plan.budget,
    spent: spent(tour),
    settlement,
    kicks,
    grades,
    maxGainBbl: tour.stats.maxGainBbl,
    maxCasingPsi: tour.stats.maxCasingPsi,
    shutIns: tour.stats.shutIns,
    assisted: tour.assistedEver,
    inZonePct: inZonePct(tour),
    incidents: tour.crew.incidents.map((i) => ({ ...i })),
    log,
    par: { hours: parCurve.map((p) => p.hours), depthFt: parCurve.map((p) => p.depthFt) },
  };
}

/**
 * Lost beats everything; a write-up kick marks the well; a well at or under
 * par and inside the plan's budget with no write-up is clean.
 */
export function verdictOf(tour: TourState, grades: Record<KickGrade, number>, vsPar: number): Verdict {
  if (tour.lost) return 'lost';
  if (grades.writeUp > 0) return 'writeUp';
  // A clean well is under par and budget with nobody hurt (a near miss is not an injury).
  const hurt = tour.crew.incidents.some((i) => i.kind !== 'nearMiss');
  if (!hurt && spent(tour) <= tour.plan.budget && vsPar <= 0) return 'clean';
  return 'handedOver';
}

/** The share card's file name: no player details, just the game, the well and the player's local date. */
export function shareFileName(wellId: string, today: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const d = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  return `flarestack-${wellId.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${d}.png`;
}
