// The career (plan v2, Career): Sundog Drilling's money, reputation and rig,
// the player's rank, and the safety record. One save slot holds one career
// and the well it is on.
//
// This file holds the shapes both the game and the screens use. Promotion,
// paying a well into the career, the bank line and the upgrade shop's rules
// arrive with save version 8.

import economy from '../data/tuning/economy.json';
import type { RigId } from '../sim/data';
import type { ContractType } from '../sim/plan';

/** The five ranks, in order. Milestone 6 plays the first two. */
export const RANKS = ['relief', 'driller', 'senior', 'toolpush', 'manager'] as const;
export type RankId = (typeof RANKS)[number];

/**
 * Rig upgrades on sale on Esker Plains (plan v2, Rig upgrades). Camera
 * package, cyber chair, remote choke, BOP upgrades and managed pressure
 * drilling come with the regions and cab views that need them.
 */
export const UPGRADES = [
  'pvt',
  'gasDetector',
  'ironRoughneck',
  'heatedFloor',
  'extraPump',
  'shakers',
  'autodriller',
] as const;
export type UpgradeId = (typeof UPGRADES)[number];

/** Travels: moves with the player to a new rig. Rig: stays bolted to the rig it was bought for. */
export type UpgradeKind = 'travels' | 'rig';

export interface OwnedUpgrade {
  id: UpgradeId;
  /** Bought second-hand at 60% of the price: raises the incident risk on the tasks it touches. */
  secondHand: boolean;
}

/** The safety record: a career stat the player protects like the budget. */
export interface SafetyRecord {
  nearMisses: number;
  recordables: number;
  lostTime: number;
  /** Career day of the last lost-time incident, or null if there has never been one. */
  lastLostTimeDay: number | null;
}

/** One finished well in the career log. */
export interface CareerWell {
  wellId: string;
  contract: ContractType;
  outcome: 'handedOver' | 'lost';
  profit: number;
  reputationChange: number;
  recordables: number;
  lostTime: number;
  /** Any assist was on at some point: the well carries the "Assisted" mark. */
  assisted: boolean;
  /** Career day the well finished. */
  day: number;
}

export interface Career {
  /** Sundog's money, dollars. Below zero is the bank line. */
  money: number;
  /** 0 to 100. */
  reputation: number;
  rank: RankId;
  /** Wells handed over at TD. */
  wellsDrilled: number;
  /** Wells counted toward the next promotion: a lost-time incident starts it again. */
  wellsTowardPromotion: number;
  /** Kicks killed cleanly over the career (Senior driller needs one). */
  kicksKilledCleanly: number;
  /** Career days, game time: what "days since the last lost-time incident" counts. */
  day: number;
  rig: RigId;
  upgrades: OwnedUpgrade[];
  safety: SafetyRecord;
  log: CareerWell[];
}

/** A new career: plan v2's starting money, reputation 20, a relief driller on the starter single. */
export function newCareer(): Career {
  return {
    money: economy.money.startingDollars,
    reputation: economy.reputation.start,
    rank: 'relief',
    wellsDrilled: 0,
    wellsTowardPromotion: 0,
    kicksKilledCleanly: 0,
    day: 0,
    rig: 'single',
    upgrades: [],
    safety: { nearMisses: 0, recordables: 0, lostTime: 0, lastLostTimeDay: null },
    log: [],
  };
}
