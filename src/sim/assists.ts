// Assists (plan v2, Teaching and assists): offered when a new career starts
// and changeable at any time in settings. Each one works by changing tuning
// values the sim already reads (call thresholds, c_perm, clock rules), so
// there is no separate code path and the balance bot can run with them on.
// No assist changes the incident rolls: the safety record means the same for
// everyone. A well drilled with any assist on is marked "Assisted".
//
// This file holds the names both the sim and the screens use. What each
// assist does to the sim lands with save version 8.

export const ASSISTS = ['earlyCalls', 'autoFlowCheck', 'slowerKicks', 'killCoach', 'steadyFast'] as const;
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
});

/** True if any assist is on. */
export function anyAssist(assists: Readonly<Assists>): boolean {
  return ASSISTS.some((id) => assists[id]);
}
