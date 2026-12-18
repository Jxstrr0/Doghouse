// The career (plan v2.1, Career): Sundog Drilling's money, reputation and
// rig, the player's rank, and the safety record. One save slot holds one
// career and the well it is on.
//
// The rules: what a finished well does to the career (finishWell), the job
// board (jobBoard), the upgrade shop (buyKit), moving to a new rig (buyRig)
// and promotion. Pure: it reads the tuning files and returns new values,
// never touching the screen or storage. Numbers live in
// src/data/tuning/career.json and economy.json, prices in rigs.json and
// upgrades.json.

import careerTuning from '../data/tuning/career.json';
import crewTuning from '../data/tuning/crew.json';
import economy from '../data/tuning/economy.json';
import { isOffshore, REGIONS, RIGS, wellById, type RigId, type WellSpec } from '../sim/data';
import { jackWaitHours } from '../sim/sea';
import seaTuning from '../data/tuning/sea.json';
import { wageDollarsPerDay } from '../sim/crewskill';
import { KIT, KIT_DATA, kitFits, SECOND_HAND_SHARE, type KitId, type KitItem, type KitKind } from '../sim/kit';
import type { ContractType } from '../sim/plan';
import { Rng } from '../sim/rng';
import { TEMPLATES, generateWell, templateById, type WellTemplate } from '../sim/templates';
import type { Settlement } from './economy';

/** The five ranks, in order. Milestone 6 plays the first two. */
export const RANKS = ['relief', 'driller', 'senior', 'toolpush', 'manager'] as const;
export type RankId = (typeof RANKS)[number];

/** Rig upgrades on sale on Esker Plains: the sim's kit list (src/sim/kit.ts). */
export const UPGRADES = KIT;
export type UpgradeId = KitId;
export type UpgradeKind = KitKind;
/** An upgrade Sundog owns: on the rig it was bought for, or travelling with the player. */
export type OwnedUpgrade = KitItem;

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
  /** Which well of a pad it was ("2 of 3"), if it was a pad well. */
  pad?: { well: number; wells: number };
}

/** A pad in progress (docs/rules/FIREWEED.md, section 7): wells from one template off one surface spot. */
export interface Pad {
  templateId: string;
  /** Pad well n is drilled from seed `${seed}-${n}`. */
  seed: string;
  /** Wells on the pad, 2 to 4. */
  wells: number;
  /** Pad wells finished so far. */
  done: number;
}

/** Sundog's crew (docs/rules/OSSARA.md, section 7). */
export interface CrewSkill {
  /** 1 to 5; 3 changes nothing. */
  stars: number;
  /** Wells together since the last star with no recordable or worse. */
  cleanWells: number;
}

export interface Career {
  /** Seeds the job board, so a career's wells come out the same after a reload. */
  seed: string;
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
  /** What was spent on the rig Sundog has now (its price and the rig kit bolted to it): sets its trade-in. */
  rigSpent: number;
  upgrades: OwnedUpgrade[];
  safety: SafetyRecord;
  log: CareerWell[];
  /** The pad being drilled, or null between pads (save version 13). */
  pad: Pad | null;
  /** The crew's skill (save version 13). */
  crew: CrewSkill;
}

/** A new career: plan v2's starting money, reputation 20, a relief driller on the starter single. */
export function newCareer(seed = 'career'): Career {
  return {
    seed,
    money: economy.money.startingDollars,
    reputation: economy.reputation.start,
    rank: 'relief',
    wellsDrilled: 0,
    wellsTowardPromotion: 0,
    kicksKilledCleanly: 0,
    day: 0,
    rig: 'single',
    rigSpent: RIGS.single.price,
    upgrades: [],
    safety: { nearMisses: 0, recordables: 0, lostTime: 0, lastLostTimeDay: null },
    log: [],
    pad: null,
    crew: { stars: careerTuning.crew.startStars, cleanWells: 0 },
  };
}

// ---------------------------------------------------------------- ranks

/** The ranks this build plays (career.json playableRanks): a Senior driller who meets Toolpush's line waits for milestone 10. */
export const PLAYABLE_RANKS = careerTuning.playableRanks as readonly RankId[];

/** The rank above, or null at the top (or at the last rank this build plays). */
export function nextRank(rank: RankId): RankId | null {
  const next = RANKS[RANKS.indexOf(rank) + 1];
  return next && PLAYABLE_RANKS.includes(next) ? next : null;
}

/** What the next promotion needs and how far along the career is, for the career screen. */
export interface PromotionProgress {
  rank: RankId;
  wells: { have: number; need: number };
  reputation: { have: number; need: number };
  kicksKilledCleanly: { have: number; need: number };
}

/** Progress toward the next rank, or null when there is no next rank to play yet. */
export function promotionProgress(career: Career): PromotionProgress | null {
  const rank = nextRank(career.rank);
  if (!rank) return null;
  const need = careerTuning.promotion[rank as Exclude<RankId, 'relief'>];
  return {
    rank,
    wells: { have: career.wellsTowardPromotion, need: need.wells },
    reputation: { have: career.reputation, need: need.reputation },
    kicksKilledCleanly: { have: career.kicksKilledCleanly, need: need.kicksKilledCleanly },
  };
}

function meets(p: PromotionProgress): boolean {
  return p.wells.have >= p.wells.need && p.reputation.have >= p.reputation.need && p.kicksKilledCleanly.have >= p.kicksKilledCleanly.need;
}

/** The contracts this rank may take. */
export function contractsFor(rank: RankId): ContractType[] {
  return careerTuning.contracts[rank] as ContractType[];
}

/** The rigs this rank may own. */
export function rigsFor(rank: RankId): RigId[] {
  return careerTuning.rigs[rank] as RigId[];
}

/**
 * The crew's stars as the tour plays them: the career's crew from Toolpush,
 * who picks the crew; before that Sundog's own crew, 3 stars, changing nothing.
 */
export function crewStarsFor(career: Career): number {
  return RANKS.indexOf(career.rank) >= RANKS.indexOf('toolpush') ? career.crew.stars : 3;
}

// ---------------------------------------------------------- a finished well

/** What a finished well brings to the career: the settlement plus what happened on it. */
export interface WellResult {
  wellId: string;
  settlement: Settlement;
  /** Kicks graded "good" on the report. */
  kicksKilledCleanly: number;
  nearMisses: number;
  recordables: number;
  lostTime: number;
  assisted: boolean;
}

/** What finishWell did, for the career screen to say. */
export interface CareerChange {
  career: Career;
  /** Interest paid on the bank line for the well's days, dollars. */
  interest: number;
  reputationChange: number;
  /** The rank the player was promoted to, if they were. */
  promotedTo: RankId | null;
  /** The operator's pad bonus paid for this well (a pad well after the first), dollars. */
  padBonus: number;
  /** The pad goes on: the rig walks to its next well. */
  walking: boolean;
  /** The crew gained a star (+1), lost one at a lost-time incident (-1), or neither (0). Toolpush and up only. */
  crewStar: number;
}

/**
 * Pays a finished well into the career: money (and bank line interest),
 * reputation (the settlement's, incidents included), the counts toward
 * promotion, the safety record, the career day and the log. Then promotes
 * the player if the next rank's line is met. Returns a new career.
 */
export function finishWell(career: Career, result: WellResult): CareerChange {
  const s = result.settlement;
  const r = economy.reputation;
  const pads = careerTuning.pads;
  const handedOver = s.outcome === 'handedOver';
  // While a pad is on, the board offers only its next well, so this is it.
  // A lost well ends the pad; otherwise the rig walks to the next one.
  const padWell = career.pad ? career.pad.done + 1 : 0;
  const padLeft = career.pad && handedOver && padWell < career.pad.wells;
  const walking = padLeft === true;
  const nextPad: Pad | null = career.pad && walking ? { ...career.pad, done: padWell } : null;
  const padBonus = career.pad && handedOver && padWell >= 2 ? pads.bonusDollars : 0;
  // A jackup moves on and then waits for a calm sea to jack up (docs/rules/GREYBANKS.md, section 4).
  const jack = walking ? { hours: 0, dollars: 0 } : jackupMoveWait(career.rig, result.wellId);
  const moveDays = walking ? pads.walkHours / 24 : careerTuning.rigMoveDays + jack.hours / 24;
  const days = s.hours / 24 + moveDays;
  // Interest on what Sundog owed going into the well.
  const interest = career.money < 0 ? -career.money * economy.money.interestPerDay * days : 0;
  // The settlement's reputation already counts the incidents (settle()).
  const reputationChange = s.reputation.change;
  const day = career.day + days;
  const next: Career = {
    ...career,
    money: Math.round(career.money + s.profit + padBonus - interest - jack.dollars),
    reputation: Math.min(r.max, Math.max(r.min, career.reputation + reputationChange)),
    wellsDrilled: career.wellsDrilled + (handedOver ? 1 : 0),
    // A lost-time incident starts the count again; this well counts only without one.
    wellsTowardPromotion: result.lostTime > 0 ? 0 : career.wellsTowardPromotion + (handedOver ? 1 : 0),
    kicksKilledCleanly: career.kicksKilledCleanly + result.kicksKilledCleanly,
    day,
    safety: {
      nearMisses: career.safety.nearMisses + result.nearMisses,
      recordables: career.safety.recordables + result.recordables,
      lostTime: career.safety.lostTime + result.lostTime,
      lastLostTimeDay: result.lostTime > 0 ? day : career.safety.lastLostTimeDay,
    },
    log: [
      ...career.log,
      {
        wellId: result.wellId,
        contract: s.contract,
        outcome: handedOver ? 'handedOver' : 'lost',
        profit: Math.round(s.profit + padBonus),
        reputationChange,
        recordables: result.recordables,
        lostTime: result.lostTime,
        assisted: result.assisted,
        day,
        ...(career.pad ? { pad: { well: padWell, wells: career.pad.wells } } : {}),
      },
    ],
    pad: nextPad,
  };
  // A Toolpush's own crew learns: a star after clean wells together, one lost at a lost-time incident.
  let crewStar = 0;
  if (RANKS.indexOf(career.rank) >= RANKS.indexOf('toolpush')) {
    const crew = career.crew;
    if (result.lostTime > 0) {
      crewStar = crew.stars > 1 ? -1 : 0;
      next.crew = { stars: crew.stars + crewStar, cleanWells: 0 };
    } else if (result.recordables > 0 || !handedOver) {
      next.crew = { ...crew, cleanWells: 0 };
    } else if (crew.cleanWells + 1 >= crewTuning.starAfterWells && crew.stars < 5) {
      crewStar = 1;
      next.crew = { stars: crew.stars + 1, cleanWells: 0 };
    } else {
      next.crew = { ...crew, cleanWells: Math.min(crewTuning.starAfterWells, crew.cleanWells + 1) };
    }
  }
  const progress = promotionProgress(next);
  let promotedTo: RankId | null = null;
  if (progress && meets(progress)) {
    promotedTo = progress.rank;
    next.rank = progress.rank;
    next.wellsTowardPromotion = 0;
  }
  return { career: next, interest: Math.round(interest), reputationChange, promotedTo, padBonus, walking, crewStar };
}

/** Whole days since the last lost-time incident, or null if there has never been one. */
export function daysSinceLostTime(career: Career): number | null {
  const last = career.safety.lastLostTimeDay;
  return last === null ? null : Math.floor(career.day - last);
}

// ------------------------------------------------------------- job board

/** A well on the job board. */
export interface Offer {
  templateId: string;
  /** Seeds the generated well (generateWell) and then the tour. */
  wellSeed: string;
  contracts: ContractType[];
  /** A pad job: its seed, how many wells, and which one this offer drills. */
  pad?: { seed: string; wells: number; well: number };
}

/** Why a template isn't on the board yet, for the career screen to show as a goal. */
export interface LockedTemplate {
  templateId: string;
  needs: { rig?: RigId; reputation?: number };
}

/**
 * True when Sundog's rig can drill a template's well: a rig at least as big
 * as the template's (a double can drill a single's well), reaching the
 * deepest TD a seed can give it.
 */
function canDrill(career: Career, t: WellTemplate): boolean {
  // An offshore rig drills only its own kind of offshore well (a jackup can't
  // stand in a semi's water), and a land rig only land wells.
  if (isOffshore(career.rig) || isOffshore(t.rig)) return career.rig === t.rig && t.tdFt * (1 + t.vary.depthPct) <= RIGS[career.rig].maxDepthFt;
  return rigRank(career.rig) >= rigRank(t.rig) && t.tdFt * (1 + t.vary.depthPct) <= RIGS[career.rig].maxDepthFt;
}

/**
 * A jackup's wait to jack up on the next location: the hours until a day of
 * sea under the jacking limit, drawn for the month of the well just
 * finished, at moveShare of the day rate (paid by Sundog). Nothing for any
 * other rig. The draw comes from the finished well's own seed, so it is the
 * same on a replay.
 */
export function jackupMoveWait(rig: RigId, wellId: string): { hours: number; dollars: number } {
  const well = wellById(wellId);
  const climate = well ? REGIONS[well.region]?.sea : undefined;
  if (rig !== 'jackup' || !well || !climate) return { hours: 0, dollars: 0 };
  const hours = jackWaitHours(climate, well.start.month, Rng.fromSeed(`${wellId}:jack`));
  return { hours, dollars: Math.round((hours / 24) * RIGS[rig].dayRate * seaTuning.moveShare) };
}

function rigRank(rig: RigId): number {
  return Object.keys(RIGS).indexOf(rig);
}

/** True when Sundog is past the bank line: only cheap daywork until it is paid down. */
export function pastBankLine(career: Career): boolean {
  return career.money < economy.money.bankLineDollars;
}

function cheapest(region: readonly WellTemplate[]): Set<string> {
  const byDepth = [...region].sort((a, b) => a.tdFt - b.tdFt);
  return new Set(byDepth.slice(0, careerTuning.board.cheapTemplates).map((t) => t.id));
}

/** The regions a list covers: the one asked for, or every region with templates. */
function regionsOf(region?: string): string[] {
  return region ? [region] : Object.keys(TEMPLATES);
}

/**
 * The templates the career can take now, region by region in each region's
 * order (every region unless one is named). A Coldspring well needs the
 * triple, so the regions open with the rigs.
 */
export function openTemplates(career: Career, region?: string): WellTemplate[] {
  return regionsOf(region).flatMap((r) => {
    const list = TEMPLATES[r] ?? [];
    const cheap = cheapest(list);
    return list.filter(
      (t) => canDrill(career, t) && career.reputation >= t.needs.reputation && (!pastBankLine(career) || cheap.has(t.id)),
    );
  });
}

/** Templates still out of reach, and what each needs. */
export function lockedTemplates(career: Career, region?: string): LockedTemplate[] {
  const open = new Set(openTemplates(career, region).map((t) => t.id));
  return regionsOf(region)
    .flatMap((r) => TEMPLATES[r] ?? [])
    .filter((t) => !open.has(t.id))
    .map((t) => {
      const needs: LockedTemplate['needs'] = {};
      if (!canDrill(career, t)) needs.rig = t.rig;
      if (career.reputation < t.needs.reputation) needs.reputation = t.needs.reputation;
      return { templateId: t.id, needs };
    });
}

/**
 * The job board after the career's last well: up to `offers` different wells
 * from the open templates, drawn from the career's seed and its well count,
 * so the same career shows the same board after a reload. Contracts are the
 * template's, cut to what the rank may take (daywork only past the bank line).
 */
export function jobBoard(career: Career, region?: string): Offer[] {
  const allowed = pastBankLine(career) ? (['daywork'] as ContractType[]) : contractsFor(career.rank);
  // On a pad, the board is the pad's next well and nothing else.
  if (career.pad) return [padOffer(career.pad, allowed)];
  const open = openTemplates(career, region);
  const board = career.log.length;
  const rng = Rng.fromSeed(`${career.seed}:${board}:board`);
  const pool = [...open];
  const offers: Offer[] = [];
  const pads = careerTuning.pads;
  while (offers.length < careerTuning.board.offers && pool.length > 0) {
    const t = pool.splice(rng.int(0, pool.length - 1), 1)[0] as WellTemplate;
    const contracts = (t.contracts ?? ['daywork']).filter((c) => allowed.includes(c));
    if (contracts.length === 0) continue;
    const seed = `${career.seed}-${board}-${offers.length}`;
    if (pads.regions.includes(t.region)) {
      // Drawn from its own stream, so boards without pads come out as they always did.
      const wells = Rng.fromSeed(`${seed}:pad`).int(pads.wells[0] ?? 2, pads.wells[1] ?? 4);
      offers.push({ templateId: t.id, wellSeed: `${seed}-1`, contracts, pad: { seed, wells, well: 1 } });
    } else {
      offers.push({ templateId: t.id, wellSeed: seed, contracts });
    }
  }
  return offers;
}

/** The pad's next well as an offer. */
function padOffer(pad: Pad, allowed: readonly ContractType[]): Offer {
  const t = templateById(pad.templateId);
  const contracts = (t?.contracts ?? ['daywork']).filter((c) => allowed.includes(c));
  const well = pad.done + 1;
  return {
    templateId: pad.templateId,
    wellSeed: `${pad.seed}-${well}`,
    // Past the bank line a pad keeps its daywork well even if the template has none.
    contracts: contracts.length > 0 ? contracts : ['daywork'],
    pad: { seed: pad.seed, wells: pad.wells, well },
  };
}

/** Taking an offer: a pad's first well starts the pad (the career is otherwise unchanged). */
export function takePad(career: Career, offer: Offer): Career {
  if (!offer.pad || career.pad) return career;
  return { ...career, pad: { templateId: offer.templateId, seed: offer.pad.seed, wells: offer.pad.wells, done: 0 } };
}

/** Walks away from the pad part-way: the rest of its wells go, and so does some reputation. */
export function quitPad(career: Career): Career {
  if (!career.pad) return career;
  const r = economy.reputation;
  return {
    ...career,
    pad: null,
    reputation: Math.min(r.max, Math.max(r.min, career.reputation - careerTuning.pads.quitReputation)),
  };
}

/**
 * The well an offer is for, as the tour drills it: the template's well for
 * the offer's seed, on Sundog's own rig, offered on the contracts the rank
 * may take (the plan screen offers only those).
 */
export function wellForOffer(career: Career, offer: Offer): WellSpec {
  const template = templateById(offer.templateId);
  if (!template) throw new Error(`No well template ${offer.templateId}`);
  return { ...generateWell(template, offer.wellSeed), rig: career.rig, contracts: [...offer.contracts] };
}

// ------------------------------------------------------------ the crew

/** A crew for hire on the Crew card. */
export interface Hire {
  stars: number;
  /** What it adds to the day rate (negative: it costs less), dollars a day. */
  wageDollarsPerDay: number;
}

/**
 * The crews a Toolpush can hire between wells: `hires` crews of 1 to 5
 * stars, drawn from the career's seed and well count (the same after a
 * reload, new after each well). None before Toolpush.
 */
export function crewHires(career: Career): Hire[] {
  if (RANKS.indexOf(career.rank) < RANKS.indexOf('toolpush')) return [];
  const rng = Rng.fromSeed(`${career.seed}:${career.log.length}:crew`);
  return Array.from({ length: crewTuning.hires }, () => {
    const stars = rng.int(1, 5);
    return { stars, wageDollarsPerDay: wageDollarsPerDay(stars) };
  });
}

/** Hires a crew off the card: it starts with no clean wells together, and the change takes the rig move day. */
export function hireCrew(career: Career, hire: Hire): Career {
  return {
    ...career,
    crew: { stars: hire.stars, cleanWells: 0 },
    day: career.day + careerTuning.rigMoveDays,
  };
}

// ------------------------------------------------------------ the shop

/** Why a purchase can't go ahead. */
export type ShopRefusal = 'money' | 'owned' | 'rank' | 'sameRig' | 'rig';

/** The price of an upgrade, new or second-hand, dollars. */
export function kitPrice(id: UpgradeId, secondHand: boolean): number {
  const price = KIT_DATA[id].price;
  return secondHand ? Math.round(price * SECOND_HAND_SHARE) : price;
}

/**
 * Buys an upgrade with money on hand (never on the bank line). Kit already
 * owned can't be bought again, except to replace second-hand kit with new.
 */
export function buyKit(career: Career, id: UpgradeId, secondHand: boolean): Career | ShopRefusal {
  if (!kitFits(id, career.rig)) return 'rig';
  const owned = career.upgrades.find((u) => u.id === id);
  if (owned && (secondHand || !owned.secondHand)) return 'owned';
  const price = kitPrice(id, secondHand);
  if (career.money < price) return 'money';
  return {
    ...career,
    money: career.money - price,
    rigSpent: career.rigSpent + (KIT_DATA[id].kind === 'rig' ? price : 0),
    upgrades: [...career.upgrades.filter((u) => u.id !== id), { id, secondHand }],
  };
}

/** What the rig Sundog has now would fetch as a trade-in, dollars. */
export function tradeIn(career: Career): number {
  return Math.round(career.rigSpent * careerTuning.tradeInShare);
}

/** What moving to another rig costs after the trade-in, dollars. */
export function rigCost(career: Career, rig: RigId): number {
  return Math.max(0, RIGS[rig].price - tradeIn(career));
}

/**
 * Moves Sundog to another rig: the old one goes as a trade-in with its rig
 * kit; kit that travels comes along.
 */
export function buyRig(career: Career, rig: RigId): Career | ShopRefusal {
  if (rig === career.rig) return 'sameRig';
  if (!rigsFor(career.rank).includes(rig)) return 'rank';
  const cost = rigCost(career, rig);
  if (career.money < cost) return 'money';
  // Kit that travels comes along; kit built into the new rig (the triple's
  // autodriller) comes with it, new.
  const built = (RIGS[rig].comesWith ?? []) as UpgradeId[];
  const kept = career.upgrades.filter((u) => KIT_DATA[u.id].kind === 'travels' && !built.includes(u.id));
  return {
    ...career,
    money: career.money - cost,
    rig,
    rigSpent: RIGS[rig].price,
    upgrades: [...kept, ...built.map((id) => ({ id, secondHand: false }))],
  };
}
