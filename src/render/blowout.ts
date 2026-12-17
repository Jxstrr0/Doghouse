// The blowout scene's timeline (plan v2.1, milestone 4; Kelbo, 17 Dec 2026):
// the spray, the crew clearing the floor, then the fire once everyone is out.
//
// "Real but never graphic": nobody is ever near the flames. The fire's start
// is worked out from the crew's own escape routes (the last hand off the rig
// plus a margin), so no tuning change can light it while anyone is still on
// the floor. tests/render/blowout.test.ts holds that rule.
//
// Pure: no DOM and no three. Times are real seconds since the window first
// showed the lost well; lengths in metres (the rig's coordinates: well
// centre x 0, z 0 on the rig floor, y 0; the doghouse toward +z).

import tuning from '../data/tuning/render.json';
import type { LostReason } from '../sim/tour';

export type Vec3 = [number, number, number];

export interface CrewMember {
  id: string;
  /** Where they stand while drilling. */
  at: Vec3;
  /** Where they work during a connection, at the rotary table (none: they stay put). */
  workAt?: Vec3;
  /** Seconds after the alarm before they move (looking, shouting, dropping tools). */
  reactS: number;
  /** The way off the rig, from where they stand. */
  route: Vec3[];
}

const B = tuning.blowout;
export const CREW: CrewMember[] = tuning.crew.members.map((m) => ({
  id: m.id,
  at: m.at as Vec3,
  ...('workAt' in m ? { workAt: m.workAt as Vec3 } : {}),
  reactS: m.reactS,
  route: m.route as Vec3[],
}));

/** Length of a path, metres. */
export function pathLength(points: Vec3[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return total;
}

/** The point `d` metres along a path (its end if past it). */
export function alongPath(points: Vec3[], d: number): Vec3 {
  let left = Math.max(0, d);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (left <= len && len > 0) {
      const f = left / len;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }
    left -= len;
  }
  return [...points[points.length - 1]!] as Vec3;
}

/** Seconds after the alarm when one crew member is off the rig (out of sight). */
export function offAt(m: CrewMember): number {
  return m.reactS + pathLength([m.at, ...m.route]) / B.runMPerS;
}

/** Seconds after the alarm when the last hand is off the rig. */
export function allOffAt(crew: CrewMember[] = CREW): number {
  return Math.max(0, ...crew.map(offAt));
}

export interface BlowoutTimes {
  /** The spray starts (null: none at the surface, as in an underground blowout). */
  sprayAt: number | null;
  /** Everyone is off the rig. */
  allOff: number;
  /** The fire starts (null: no fire). Always after allOff. */
  fireAt: number | null;
  /** The end-of-tour card can show. */
  cardAt: number;
}

export function blowoutTimes(reason: LostReason, crew: CrewMember[] = CREW): BlowoutTimes {
  const allOff = allOffAt(crew);
  if (reason === 'underground') {
    // The well breaks down below the shoe: the crew still clears the rig,
    // but nothing comes out at the surface and nothing burns.
    return { sprayAt: null, allOff, fireAt: null, cardAt: allOff + B.cardAfterS };
  }
  const fireAt = allOff + B.fireAfterAllOffS;
  return { sprayAt: B.sprayAtS, allOff, fireAt, cardAt: fireAt + B.cardAfterS };
}

export interface CrewPose {
  id: string;
  /** Where they are; meaningless once `off`. */
  at: Vec3;
  /** Facing, radians about y (0 looks toward +z). */
  heading: number;
  running: boolean;
  /** Off the rig and out of sight: not drawn. */
  off: boolean;
}

/** Where each hand is `t` seconds after the alarm. */
export function crewAt(t: number, crew: CrewMember[] = CREW): CrewPose[] {
  return crew.map((m) => {
    const path = [m.at, ...m.route];
    if (t < m.reactS) return { id: m.id, at: [...m.at] as Vec3, heading: headingTo(m.at, path[1] ?? m.at), running: false, off: false };
    const d = (t - m.reactS) * B.runMPerS;
    const total = pathLength(path);
    const at = alongPath(path, d);
    const ahead = alongPath(path, d + 0.3);
    return { id: m.id, at, heading: headingTo(at, ahead), running: d < total, off: d >= total };
  });
}

function headingTo(a: Vec3, b: Vec3): number {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  return dx === 0 && dz === 0 ? 0 : Math.atan2(dx, dz);
}

export interface BlowoutLook {
  /** 0 to 1: the mud and gas spray (rises fast, stays). */
  spray: number;
  /** 0 to 1: the fire (only ever after everyone is off). */
  fire: number;
  /** 0 to 1: smoke over the rig. */
  smoke: number;
}

/** How much spray, fire and smoke show `t` seconds after the alarm. */
export function blowoutLook(reason: LostReason, t: number, crew: CrewMember[] = CREW): BlowoutLook {
  const times = blowoutTimes(reason, crew);
  const ramp = (start: number | null, over: number): number =>
    start === null ? 0 : Math.min(1, Math.max(0, (t - start) / over));
  const spray = ramp(times.sprayAt, B.sprayRiseS);
  const fire = ramp(times.fireAt, B.fireGrowS);
  return { spray, fire, smoke: fire };
}
