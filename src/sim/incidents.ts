// Crew incidents (plan v2.1, Safety and incidents): the names both the sim
// and the screens use. Every crew task rolls once on the sim's own seeded
// incident stream, so replays and the balance bot see the same incidents and
// adding them never shifts the kicks. The rolls, multipliers and what each
// kind does are in src/sim/crew.ts (save version 9), with the numbers in
// src/data/tuning/safety.json.

/** How bad it was. Real but never graphic: people get hurt off camera. */
export const INCIDENT_KINDS = ['nearMiss', 'recordable', 'lostTime'] as const;
export type IncidentKind = (typeof INCIDENT_KINDS)[number];

/** The crew tasks that roll for an incident. */
export const CREW_TASKS = ['connection', 'tripStand', 'casingJoint', 'mixMud', 'steamLines', 'sourGas', 'craneLift'] as const;
export type CrewTask = (typeof CREW_TASKS)[number];

/**
 * What raised the chance, for the incident report card: the cause the player
 * controlled, or 'none' when the work was done right and it happened anyway.
 * When more than one applies, the card names the biggest multiplier.
 */
// breathingAir: the crew was working on breathing air (heavy gear, hard to
// hear). noBreathingAir: H2S passed the exposure line before the crew was on
// air (src/sim/h2s.ts); it is the only cause of an H2S exposure. heat: the
// crew was on the heat rule, the air over 104 °F (src/sim/heat.ts).
export const INCIDENT_CAUSES = ['fastMode', 'ignoredFreezeUp', 'tiredCrew', 'secondHandKit', 'breathingAir', 'noBreathingAir', 'heat', 'heavySea', 'none'] as const;
export type IncidentCause = (typeof INCIDENT_CAUSES)[number];

/** What happened, in a few plain words on the card and the radio. */
export const INCIDENT_WHATS = ['pinchedHand', 'slipOnFloor', 'struckByPipe', 'chemicalSplash', 'backStrain', 'gasExposure', 'struckByLoad'] as const;
export type IncidentWhat = (typeof INCIDENT_WHATS)[number];

export interface Incident {
  kind: IncidentKind;
  task: CrewTask;
  cause: IncidentCause;
  what: IncidentWhat;
  /** Tour time when it happened, game seconds. */
  atSeconds: number;
  /** Hours into the crew's 12-hour tour (the tired-crew multiplier reads this). */
  tourHour: number;
  /** Hole depth then, ft. */
  depthFt: number;
}
