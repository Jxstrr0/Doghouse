// The hook-load model and the brake handle (plan v2.1, milestone 9).
//
// The weight indicator in a real doghouse reads the hook load: everything
// hanging from the travelling block. With the bit off bottom and turning, that
// is the block plus the string's weight in mud. Let the block down onto the
// bottom and some of that weight moves from the hook onto the bit, so
//
//   weight on bit = off-bottom weight - hook load
//
// which is how a driller reads weight on bit. Picking up drags the pipe along
// the hole wall and reads heavy; sliding down without turning reads light;
// turning takes most of the drag away.
//
// The brake handle doesn't set weight on bit; it lets the block down. The pipe
// is a long spring, so when the block goes down faster than the bit drills,
// the weight builds, and when the bit drills faster than the block comes down,
// it "drills off". Hold the handle still and the weight settles where the
// drilling rate matches the feed: hard rock drills slowly, so the same feed
// stacks more weight there, and a drilling break drills the weight off.
//
// Pure: no DOM, no clock, no Math.random. Lengths in ft, weights in klb.

import tuning from '../data/tuning/hookload.json';
import type { RigSpec } from './data';

/** The rig ids listed in hookload.json (any other takes the default). */
type Listed = keyof typeof tuning.bha;

function bhaOf(rigId: string): { ft: number; odIn: number; idIn: number } {
  return tuning.bha[(rigId in tuning.bha ? rigId : 'default') as Listed];
}

/** Length of the bottomhole assembly (the collars), ft. */
export function bhaFt(rigId: string): number {
  return bhaOf(rigId).ft;
}

/** The collars' weight in air, lb per ft. */
export function collarLbPerFt(rigId: string): number {
  const bha = bhaOf(rigId);
  return tubeLbPerFt(bha.odIn, bha.idIn, false);
}

/** The travelling block (and top drive) the hook load always includes, klb. */
export function blockKlb(rigId: string): number {
  const b = tuning.blockKlb as Record<string, number>;
  return b[rigId] ?? tuning.blockKlb.default;
}

/**
 * Buoyancy factor: what steel weighs in mud as a share of its weight in air.
 *   BF = 1 - MW / 65.5      (65.5 ppg is steel)
 * 10 ppg mud gives 0.847.
 */
export function buoyancyFactor(mudPpg: number): number {
  return Math.max(0, 1 - mudPpg / tuning.steelPpg);
}

/** Steel area of a tube, square inches: pi / 4 x (OD^2 - ID^2). */
export function steelAreaSqIn(odIn: number, idIn: number): number {
  return (Math.PI / 4) * (odIn * odIn - idIn * idIn);
}

/**
 * Weight in air of a tube, lb per ft: 3.4 x steel area (steel is 490 lb per
 * cubic ft, so 3.4 lb per ft for each square inch). Drill pipe adds its tool
 * joints: 4.5 in pipe of 3.826 in bore comes to 16.2 lb per ft, near its
 * 16.6 lb nominal weight. 6.25 in collars of 2.25 in bore weigh 90.8.
 */
export function tubeLbPerFt(odIn: number, idIn: number, toolJoints: boolean): number {
  const plain = tuning.steelLbPerFtPerSqIn * steelAreaSqIn(odIn, idIn);
  return toolJoints ? plain * tuning.toolJointFactor : plain;
}

/**
 * The string's weight in air for a bit at `depthFt`, klb: collars at the
 * bottom (as many as fit), drill pipe above them.
 */
export function stringAirKlb(depthFt: number, rigId: string, rig: RigSpec): number {
  const bha = bhaOf(rigId);
  const collarFt = Math.min(Math.max(0, depthFt), bha.ft);
  const pipeFt = Math.max(0, depthFt - bha.ft);
  return (
    (collarFt * tubeLbPerFt(bha.odIn, bha.idIn, false) + pipeFt * tubeLbPerFt(rig.pipeOdIn, rig.pipeIdIn, true)) / 1000
  );
}

/** The string's weight in mud, klb (no block): what the bit could take if the block let it all down. */
export function freeWeightKlb(depthFt: number, mudPpg: number, rigId: string, rig: RigSpec): number {
  return stringAirKlb(depthFt, rigId, rig) * buoyancyFactor(mudPpg);
}

/** The collars' weight in mud, klb: the weight on bit that keeps the pipe above them in tension. */
export function bhaWeightKlb(mudPpg: number, rigId: string): number {
  const bha = bhaOf(rigId);
  return (bha.ft * tubeLbPerFt(bha.odIn, bha.idIn, false) * buoyancyFactor(mudPpg)) / 1000;
}

/**
 * How stiff the string is as a spring, klb per ft of block travel:
 *   k = E x A / L
 * (Hooke's law for a bar; E 30,000,000 psi for steel, A the drill pipe's
 * steel area, L the string length). 3,000 ft of 4.5 in pipe gives 44 klb a
 * foot. The collars are far stiffer than the pipe, so the pipe's area is used
 * for the whole length.
 */
export function stretchKlbPerFt(depthFt: number, rig: RigSpec): number {
  const area = steelAreaSqIn(rig.pipeOdIn, rig.pipeIdIn);
  const length = Math.max(tuning.minStretchFt, depthFt);
  return (tuning.youngsModulusPsi * area) / length / 1000;
}

/**
 * How fast the brake lets the block down, ft per second, for a handle
 * position from 0 (brake set) to 1 (fully off):
 *   feed = 60 ft/min x release^2
 * A quarter off is 3.75 ft a minute (225 ft/hr), a drilling pace; fully off
 * drops the block a foot a second.
 */
export function feedFtPerSec(release: number): number {
  const r = Math.min(1, Math.max(0, release));
  return (tuning.brake.maxFeedFtPerMin / 60) * Math.pow(r, tuning.brake.feedExponent);
}

/** The handle position that feeds at `ftPerSec` (the reverse of feedFtPerSec). */
export function releaseFor(ftPerSec: number): number {
  const max = tuning.brake.maxFeedFtPerMin / 60;
  if (ftPerSec <= 0) return 0;
  return Math.min(1, Math.pow(ftPerSec / max, 1 / tuning.brake.feedExponent));
}

/** Where the bit sits, and the weight on it, under the brake. Saved in the tour (version 10). */
export interface StringState {
  /** Height of the bit above the bottom of the hole, ft (0 on bottom). */
  offBottomFt: number;
  /** Weight on bit, klb. */
  wobKlb: number;
}

/** A string hanging just off bottom, as the crew leaves it after a connection. */
export function pickedUp(): StringState {
  return { offBottomFt: tuning.brake.pickUpFt, wobKlb: 0 };
}

/**
 * One step of the brake, `dt` game seconds. The bit drills at
 * `ropFtPerSec(wob)` (0 when it isn't drilling). Off bottom, the block comes
 * down at the feed rate until the bit tags bottom; on bottom, the string
 * squeezes by however much more the block came down than the bit drilled:
 *   dW/dt = k x (feed - ROP)
 * Solved a step at a time with the drilling rate taken at the new weight
 * (drilling rate is close to straight in weight below the founder point), so
 * the step is steady at any stiffness. The weight never goes past what the
 * string weighs in mud: there is nothing more to let down.
 */
export function brakeStep(
  s: StringState,
  p: {
    release: number;
    dt: number;
    stiffKlbPerFt: number;
    freeKlb: number;
    /** Drilling rate at a weight, ft per second (0 when the bit isn't cutting). */
    ropFtPerSec: (wobKlb: number) => number;
    /** Above this weight the drilling rate stops rising (the rig's top weight on bit). */
    founderKlb: number;
  },
): StringState {
  const feed = feedFtPerSec(p.release);
  let travel = feed * p.dt;
  let offBottom = s.offBottomFt;
  let wob = s.wobKlb;
  if (offBottom > 0) {
    if (travel <= offBottom) return { offBottomFt: offBottom - travel, wobKlb: 0 };
    // Tagged bottom part-way through the step: the rest of the travel squeezes the string.
    travel -= offBottom;
    offBottom = 0;
    wob = 0;
  }
  const k = p.stiffKlbPerFt;
  // Drilling rate as slope x weight below the founder point, flat above it.
  const w0 = Math.max(1, wob);
  let slope = 0;
  let flat = 0;
  if (wob < p.founderKlb) slope = p.ropFtPerSec(Math.min(w0, p.founderKlb)) / w0;
  else flat = p.ropFtPerSec(p.founderKlb);
  // W' = W + k (travel - flat dt - slope W' dt)  =>  W' = (W + k (travel - flat dt)) / (1 + k slope dt)
  let next = (wob + k * (travel - flat * p.dt)) / (1 + k * slope * p.dt);
  next = Math.min(Math.max(0, next), Math.max(0, p.freeKlb));
  return { offBottomFt: offBottom, wobKlb: next };
}

/** What the string is doing, for the weight indicator. */
export type StringMotion = 'rotating' | 'still' | 'pickUp' | 'slackOff' | 'slips';

/**
 * The hook load, klb: the block plus the string in mud, with drag added
 * picking up and partly taken off sliding down, less the weight on bit.
 * In the slips the hook holds only the block.
 */
export function hookLoadKlb(p: {
  blockKlb: number;
  freeKlb: number;
  wobKlb: number;
  dragPct: number;
  motion: StringMotion;
  /** Friction along a slanted hole, klb (docs/rules/FIREWEED.md section 5): added picking up, taken off slacking off. */
  frictionKlb?: number;
}): number {
  const drag = Math.max(0, p.dragPct) / 100;
  const friction = Math.max(0, p.frictionKlb ?? 0);
  switch (p.motion) {
    case 'slips':
      return p.blockKlb;
    case 'pickUp':
      return p.blockKlb + p.freeKlb * (1 + drag) + friction;
    case 'slackOff':
      return p.blockKlb + Math.max(0, p.freeKlb * (1 - tuning.brake.slackOffDragShare * drag) - friction - p.wobKlb);
    default:
      return p.blockKlb + Math.max(0, p.freeKlb - p.wobKlb);
  }
}

/** Bit life lost to weight past the rig's top weight on bit, percent, over `feet` drilled. */
export function overloadWearPct(wobKlb: number, founderKlb: number, feet: number): number {
  const over = wobKlb - founderKlb;
  return over > 0 ? (tuning.overload.wearPctPer10FtPerKlb * over * feet) / 10 : 0;
}

/** True when the floorhand should call the weight: well past what the bit takes. */
export function overloaded(wobKlb: number, founderKlb: number): boolean {
  return wobKlb > founderKlb + tuning.overload.callOverKlb;
}

/** The connection's weight-indicator phase from how far through it is (0 to 1). */
export function connectionMotion(done: number): StringMotion {
  const c = tuning.connection;
  if (done < c.pickUpShare) return 'pickUp';
  if (done > 1 - c.slackOffShare) return 'slackOff';
  return 'slips';
}
