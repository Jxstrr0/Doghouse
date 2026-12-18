// The career screen's words (plan v2.1, Career and Ranks; milestone 6): who
// Sundog is now, how far the next promotion is, what the last well did, and
// the job board. No page here: src/ui/career.ts draws it. Pure, so it is
// tested without a page. The rules are src/game/career.ts.

import { t, tDynamic } from '../data/strings';
import careerTuning from '../data/tuning/career.json';
import crewTuning from '../data/tuning/crew.json';
import {
  crewHires,
  jobBoard,
  kitPrice,
  lockedTemplates,
  pastBankLine,
  promotionProgress,
  RANKS,
  rigCost,
  rigsFor,
  tradeIn,
  UPGRADES,
  wellForOffer,
  type Career,
  type CareerChange,
  type Offer,
  type UpgradeId,
} from '../game/career';
import { RIGS, type RigId } from '../sim/data';
import { KIT_DATA, kitFits } from '../sim/kit';
import { wellName } from '../game/wellname';
import type { ContractType } from '../sim/plan';
import { num, type Formatter } from './format';
import { safetyLine } from './planview';

/** One well on the job board. */
export interface OfferCard {
  offer: Offer;
  /** The operator and lease, as on the sign at the lease road. */
  title: string;
  /** Depth to TD and the rig. */
  facts: string;
  /** The contracts it can be drilled on. */
  contracts: string;
  /** "A pad of 3 wells…" on a pad's first well, "Pad well 2 of 3" after; null for a single well. */
  pad: string | null;
}

export interface CareerView {
  /** "Relief driller at Sundog Drilling". */
  title: string;
  /** How far the next rank is, or that the next rank comes later. */
  promotion: string;
  /** Money on hand, or what is owed on the bank line (amber, red past the line). */
  money: { label: string; value: string; level: 'ok' | 'warn' | 'danger' };
  reputation: string;
  safety: string;
  /** What the last well did to the career, or null before the first one. */
  change: string | null;
  /** True when the change was a promotion (the screen makes it stand out). */
  promoted: boolean;
  offers: OfferCard[];
  /** Said when the board is empty. */
  empty: string | null;
  /** The wells still out of reach, grouped by what opens them. */
  locked: string[];
  /** The Crew card, from Toolpush: Sundog's crew and the crews for hire. */
  crew: { line: string; hires: HireCard[] } | null;
  /** On a pad, between its wells: where the pad stands and the button to walk away. */
  pad: { line: string; quit: string } | null;
  shop: { items: ShopItem[]; rigs: RigOfferView[] };
}

/** A crew for hire on the Crew card. */
export interface HireCard {
  index: number;
  title: string;
  facts: string;
  about: string;
}

/** A button in the shop: its words and whether Sundog has the money. */
export interface ShopButton {
  label: string;
  price: number;
  affordable: boolean;
}

/** One upgrade in the shop. */
export interface ShopItem {
  id: UpgradeId;
  name: string;
  effect: string;
  /** Travels with the player, or stays with the rig it was bought for. */
  kind: string;
  /** "On the rig" (and whether second-hand), or null if Sundog hasn't got it. */
  owned: string | null;
  /** Null once it's owned new. */
  buyNew: ShopButton | null;
  /** Null once it's owned at all. */
  buySecondHand: ShopButton | null;
}

/** Another rig Sundog could move to. */
export interface RigOfferView {
  rig: RigId;
  title: string;
  /** The price, the trade-in and what's left to pay. */
  facts: string;
  /** Null while the rank can't own it yet. */
  buy: ShopButton | null;
  /** Why it can't be bought yet, or what happens to the rig kit. */
  note: string;
}

/** The career screen in words, in the player's units. `change` is the last well's, if one was just paid. */
export function careerView(career: Career, f: Formatter, change: CareerChange | null = null): CareerView {
  const offers = jobBoard(career).map((offer) => offerCard(career, offer, f));
  const bankLine = career.money < 0;
  return {
    title: t('career.title', { rank: tDynamic(`career.rank.${career.rank}`) }),
    promotion: promotionLine(career),
    money: {
      label: bankLine ? t('career.money.owed') : t('career.money.onHand'),
      value: f.money(Math.abs(career.money)),
      level: pastBankLine(career) ? 'danger' : bankLine ? 'warn' : 'ok',
    },
    reputation: t('career.reputation', { n: num(career.reputation) }),
    safety: safetyLine(career) ?? '',
    change: change ? changeLine(change, f) : null,
    promoted: change?.promotedTo != null,
    offers,
    empty: offers.length === 0 ? t('career.board.empty') : null,
    locked: lockedLines(career),
    crew: crewCard(career, f),
    pad: career.pad
      ? {
          line: t('career.pad.line', { done: num(career.pad.done), wells: num(career.pad.wells) }),
          quit: t('career.pad.quit', { n: num(careerTuning.pads.quitReputation) }),
        }
      : null,
    shop: { items: shopItems(career, f), rigs: rigOffers(career, f) },
  };
}

function shopItems(career: Career, f: Formatter): ShopItem[] {
  // Kit that only fits a bigger rig (the high-temperature MWD) isn't offered on a small one.
  return UPGRADES.filter((id) => kitFits(id, career.rig)).map((id) => {
    const owned = career.upgrades.find((u) => u.id === id) ?? null;
    const button = (secondHand: boolean): ShopButton => {
      const price = kitPrice(id, secondHand);
      return {
        label: t(secondHand ? 'career.shop.buySecondHand' : 'career.shop.buyNew', { price: f.money(price) }),
        price,
        affordable: career.money >= price,
      };
    };
    return {
      id,
      name: tDynamic(`upgrade.${id}.name`),
      effect: tDynamic(`upgrade.${id}.effect`),
      kind: KIT_DATA[id].kind === 'travels' ? t('career.shop.travels') : t('career.shop.rigKit'),
      owned: owned ? t(owned.secondHand ? 'career.shop.ownedSecondHand' : 'career.shop.owned') : null,
      buyNew: owned && !owned.secondHand ? null : button(false),
      buySecondHand: owned ? null : button(true),
    };
  });
}

/** Every rig some rank may own, but the one Sundog has. */
function rigOffers(career: Career, f: Formatter): RigOfferView[] {
  const all = [...new Set(RANKS.flatMap((rank) => rigsFor(rank)))].filter((rig) => rig !== career.rig);
  return all.map((rig) => {
    const opensAt = RANKS.find((rank) => rigsFor(rank).includes(rig));
    const allowed = rigsFor(career.rank).includes(rig);
    const cost = rigCost(career, rig);
    return {
      rig,
      title: tDynamic(`report.rig.${rig}`),
      facts: t('career.rig.facts', {
        price: f.money(RIGS[rig].price),
        tradeIn: f.money(tradeIn(career)),
        current: tDynamic(`career.rig.${career.rig}`),
        cost: f.money(cost),
      }),
      buy: allowed
        ? { label: t('career.rig.buy', { rig: tDynamic(`career.rig.${rig}`) }), price: cost, affordable: career.money >= cost }
        : null,
      note: [
        allowed || !opensAt ? t('career.rig.kitNote') : t('career.rig.opensAt', { rank: tDynamic(`career.rank.${opensAt}`) }),
        // One sentence for everything built in: "Comes with its own autodriller, iron roughneck and gas detector, new."
        ...(RIGS[rig].comesWith?.length
          ? [t('career.rig.comesWith', { kit: KIT_LIST.format(RIGS[rig].comesWith!.map((id) => tDynamic(`upgrade.${id}.name`).toLowerCase())) })]
          : []),
      ].join(' '),
    };
  });
}

/** Joins kit names the Canadian English way: "a, b and c". */
const KIT_LIST = new Intl.ListFormat('en-CA', { style: 'long', type: 'conjunction' });

function offerCard(career: Career, offer: Offer, f: Formatter): OfferCard {
  const well = wellForOffer(career, offer);
  return {
    offer,
    title: wellName(well),
    facts: t('career.offer.facts', {
      td: f.full(f.depth, well.tdFt),
      rig: tDynamic(`report.rig.${well.rig}`),
    }),
    contracts: contractList(offer.contracts),
    pad: padLine(offer, f),
  };
}

/** The Crew card: a Toolpush's crew, how close the next star is, and the crews for hire. */
function crewCard(career: Career, f: Formatter): CareerView['crew'] {
  const hires = crewHires(career);
  if (hires.length === 0) return null;
  const crew = career.crew;
  const need = crewTuning.starAfterWells;
  const progress =
    crew.stars >= 5 ? t('career.crew.top') : t('career.crew.clean', { n: num(crew.cleanWells), need: num(need) });
  return {
    line: t('career.crew.line', { stars: num(crew.stars), about: tDynamic(`career.crew.about.${crew.stars}`), progress }),
    hires: hires.map((h, index) => ({
      index,
      title: t('career.crew.hire.title', { n: num(index + 1), stars: num(h.stars) }),
      facts: t('career.crew.hire.facts', { wage: wageText(h.wageDollarsPerDay, f) }),
      about: tDynamic(`career.crew.about.${h.stars}`),
    })),
  };
}

function wageText(dollars: number, f: Formatter): string {
  if (dollars === 0) return t('career.crew.wage.same');
  return t(dollars > 0 ? 'career.crew.wage.more' : 'career.crew.wage.less', { money: f.money(Math.abs(dollars)) });
}

/** What a pad offer means: how many wells, the walk and the bonus; later, which well this is. */
function padLine(offer: Offer, f: Formatter): string | null {
  const pad = offer.pad;
  if (!pad) return null;
  if (pad.well > 1) return t('career.offer.padWell', { well: num(pad.well), wells: num(pad.wells) });
  return t('career.offer.pad', {
    wells: num(pad.wells),
    hours: num(careerTuning.pads.walkHours),
    bonus: f.money(careerTuning.pads.bonusDollars),
  });
}

/** "Daywork", "Daywork or footage". */
function contractList(contracts: readonly ContractType[]): string {
  // "Daywork or footage": only the first name keeps its capital.
  const names = contracts.map((c, i) => (i === 0 ? tDynamic(`contract.${c}`) : tDynamic(`contract.${c}`).toLowerCase()));
  if (names.length <= 1) return names[0] ?? '';
  return t('career.offer.or', { first: names.slice(0, -1).join(', '), last: names[names.length - 1] ?? '' });
}

/** Wells to go, and any reputation or clean kills still needed, for the next rank. */
function promotionLine(career: Career): string {
  const p = promotionProgress(career);
  if (!p) return t('career.promotion.later');
  const rank = tDynamic(`career.rank.${p.rank}`);
  const parts = [t('career.promotion.wells', { have: num(Math.min(p.wells.have, p.wells.need)), need: num(p.wells.need) })];
  if (p.reputation.need > 0) parts.push(t('career.promotion.reputation', { need: num(p.reputation.need) }));
  if (p.kicksKilledCleanly.need > 0) parts.push(t('career.promotion.kicks', { need: num(p.kicksKilledCleanly.need) }));
  return t('career.promotion', { rank, needs: parts.join(', ') });
}

/** "Last well: +$45,210, reputation +7." plus interest and a promotion. */
function changeLine(change: CareerChange, f: Formatter): string {
  const last = change.career.log[change.career.log.length - 1];
  const profit = last?.profit ?? 0;
  const parts = [
    t('career.change', {
      money: profit < 0 ? f.money(profit) : `+${f.money(profit)}`,
      reputation: change.reputationChange > 0 ? `+${num(change.reputationChange)}` : num(change.reputationChange),
    }),
  ];
  if (change.interest > 0) parts.push(t('career.change.interest', { money: f.money(change.interest) }));
  if (change.padBonus > 0) parts.push(t('career.change.padBonus', { money: f.money(change.padBonus) }));
  if (change.walking) parts.push(t('career.change.walking', { hours: num(careerTuning.pads.walkHours) }));
  if (change.crewStar > 0) parts.push(t('career.change.crewUp', { stars: num(change.career.crew.stars) }));
  if (change.crewStar < 0) parts.push(t('career.change.crewDown', { stars: num(change.career.crew.stars) }));
  if (change.promotedTo) parts.push(t('career.change.promoted', { rank: tDynamic(`career.rank.${change.promotedTo}`) }));
  return parts.join(' ');
}

/** "1 more well opens at reputation 24." Grouped, so a long list reads as a few goals. */
function lockedLines(career: Career): string[] {
  const groups = new Map<string, number>();
  for (const l of lockedTemplates(career)) {
    const key =
      l.needs.rig && l.needs.reputation !== undefined
        ? t('career.locked.both', { rig: tDynamic(`career.rig.${l.needs.rig}`), n: num(l.needs.reputation) })
        : l.needs.rig
          ? t('career.locked.rig', { rig: tDynamic(`career.rig.${l.needs.rig}`) })
          : l.needs.reputation !== undefined
            ? t('career.locked.reputation', { n: num(l.needs.reputation) })
            : t('career.locked.bankLine');
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return [...groups].map(([needs, count]) =>
    t(count === 1 ? 'career.locked.one' : 'career.locked.many', { count: num(count), needs }),
  );
}
