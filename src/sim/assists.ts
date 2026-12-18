// Assists (plan v2, Teaching and assists): offered when a new career starts
// and changeable at any time in settings. Each one works by changing tuning
// values the sim already reads (call thresholds, c_perm, clock rules), so
// there is no separate code path and the balance bot can run with them on.
// No assist changes the incident rolls: the safety record means the same for
// everyone. A well drilled with any assist on is marked "Assisted".
//
// The tour carries the assists that are on (tour.assists) and latches
// tour.assistedEver once any has been on; the screens call setAssists when a
// tour is made or loaded and whenever the setting changes. What each one
// scales is in src/data/tuning/assists.json; the sim reads it through the
// helpers below.

import tuning from '../data/tuning/assists.json';
import drill from '../data/tuning/drilling.json';
import wellTuning from '../data/tuning/well.json';
import type { TourState } from './tour';

export const ASSISTS = ['earlyCalls', 'autoFlowCheck', 'slowerKicks', 'killCoach', 'steadyFast', 'ddSlides'] as const;
export type AssistId = (typeof ASSISTS)[number];

/** Which assists are on. */
export type Assists = Record<AssistId, boolean>;

/** Every assist off: the default for a new career. */
export const NO_ASSISTS: Readonly<Assists> = Object.freeze({
  earlyCalls: false,
  autoFlowCheck: false,
  slowerKicks: false,
  killCoach: false,
  steadyFast: false,
  ddSlides: false,
});

/** True if any assist is on. */
export function anyAssist(assists: Readonly<Assists>): boolean {
  return ASSISTS.some((id) => assists[id]);
}

/** Sets the tour's assists (a copy) and latches the "Assisted" mark if any is on. */
export function setAssists(tour: TourState, assists: Readonly<Assists>): void {
  tour.assists = { ...NO_ASSISTS, ...assists };
  if (anyAssist(tour.assists)) tour.assistedEver = true;
}

/** When the crew speaks up about the pit, gas and the bit (Early calls lowers the bar). */
export function callThresholds(assists: Readonly<Assists>): { pitGainBbl: number; gasUnits: number; bitPct: number } {
  const a = drill.calls;
  if (!assists.earlyCalls) return { pitGainBbl: a.pitGainBbl, gasUnits: a.gasUnits, bitPct: a.bitPct };
  const e = tuning.earlyCalls;
  return { pitGainBbl: a.pitGainBbl * e.callShare, gasUnits: a.gasUnits * e.callShare, bitPct: e.bitPct };
}

/** Influx scale: Slower kicks halves it. */
export function influxScale(assists: Readonly<Assists>): number {
  return assists.slowerKicks ? tuning.slowerKicks.influxFactor : 1;
}

/** How often the kill coach checks and how much drift it lets go (Kill coach tightens both). */
export function killCoaching(assists: Readonly<Assists>): { everySeconds: number; tolerancePsi: number } {
  const k = wellTuning.kill;
  if (!assists.killCoach) return { everySeconds: k.coachEverySeconds, tolerancePsi: k.coachTolerancePsi };
  const c = tuning.killCoach;
  return { everySeconds: k.coachEverySeconds * c.everyFactor, tolerancePsi: k.coachTolerancePsi * c.toleranceFactor };
}
