// Rig kit (plan v2.1, Rig upgrades): what each upgrade changes in the well
// model. The career (src/game/career.ts) buys kit; a tour carries the kit on
// its rig, and the sim reads it through the helpers here, so every effect
// lives in one place with its number in src/data/upgrades.json.
//
// Pure: no DOM, no clock, no Math.random.

import upgrades from '../data/upgrades.json';
import { RIGS, type RigId, type RigSpec } from './data';

/**
 * Upgrades on sale on Esker Plains. Camera package, cyber chair, remote
 * choke, BOP upgrades and managed pressure drilling come with the regions
 * and cab views that need them.
 */
export const KIT = ['pvt', 'gasDetector', 'ironRoughneck', 'heatedFloor', 'extraPump', 'shakers', 'autodriller', 'hiTempMwd'] as const;
export type KitId = (typeof KIT)[number];

/** Travels: moves with the player to a new rig. Rig: stays bolted to the rig it was bought for. */
export type KitKind = 'travels' | 'rig';

/** One piece of kit on the rig. */
export interface KitItem {
  id: KitId;
  /** Bought second-hand at 60% of the price: raises the incident risk on the tasks it touches. */
  secondHand: boolean;
}

export const KIT_DATA = upgrades.items as unknown as Record<KitId, { price: number; kind: KitKind; rigs?: RigId[] }>;
export const SECOND_HAND_SHARE = upgrades.secondHandShare;

/** True when the kit fits the rig: most fits any rig, some only the big ones (upgrades.json `rigs`). */
export function kitFits(id: KitId, rig: RigId): boolean {
  const rigs = KIT_DATA[id].rigs;
  return !rigs || rigs.includes(rig);
}

/** True when the rig has this kit, new or second-hand. */
export function hasKit(kit: readonly KitItem[], id: KitId): boolean {
  return kit.some((k) => k.id === id);
}

/** True when the rig has this kit second-hand. */
export function secondHandKit(kit: readonly KitItem[], id: KitId): boolean {
  return kit.some((k) => k.id === id && k.secondHand);
}

/**
 * The rig as the kit leaves it: the iron roughneck shortens connections and
 * an extra pump raises the top of the pump range.
 */
export function rigWithKit(rigId: RigId, kit: readonly KitItem[]): RigSpec {
  const rig = RIGS[rigId];
  let out = rig;
  if (hasKit(kit, 'ironRoughneck')) {
    out = { ...out, connectionMinutes: out.connectionMinutes * upgrades.items.ironRoughneck.connectionFactor };
  }
  if (hasKit(kit, 'extraPump')) {
    out = { ...out, gpm: [out.gpm[0], Math.round(out.gpm[1] * upgrades.items.extraPump.gpmFactor)] };
  }
  return out;
}

/** How fast drilled solids creep the mud weight, ppg per 1,000 ft: better shakers slow it. */
export function mudDriftPpgPer1000Ft(kit: readonly KitItem[], base: number): number {
  return hasKit(kit, 'shakers') ? upgrades.items.shakers.driftPpgPer1000Ft : base;
}

/** Bit bounce wear scale: the autodriller holds the weight steady. */
export function bounceFactor(kit: readonly KitItem[]): number {
  return hasKit(kit, 'autodriller') ? upgrades.items.autodriller.bounceFactor : 1;
}

/** Freeze-up build-up scale: the heated floor halves it. */
export function freezeFactor(kit: readonly KitItem[]): number {
  return hasKit(kit, 'heatedFloor') ? upgrades.items.heatedFloor.freezeFactor : 1;
}
