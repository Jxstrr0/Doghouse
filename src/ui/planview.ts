// The plan screen's words and numbers (plan v2, Plan screen), worked out
// from the well file and the player's choices. No page here: src/ui/plan.ts
// draws it. Everything is in the player's units.
//
// Par, prices and kick tolerance all come from src/sim/plan.ts, so the plan
// screen and the tour agree to the dollar.

import { t, tDynamic } from '../data/strings';
import economy from '../data/tuning/economy.json';
import drilling from '../data/tuning/drilling.json';
import { REGIONS, RIGS, type BitType, type WellSpec } from '../sim/data';
import { daysSinceLostTime, type Career } from '../game/career';
import seaTuning from '../data/tuning/sea.json';
import { casingLimitFt, expectedJackHours } from '../sim/sea';
import { seaNowFt, seaOutlook } from '../sim/seatour';
import type { TourState } from '../sim/tour';
import {
  casingRange,
  defaultChoices,
  makePlan,
  mudChoices,
  offeredContracts,
  parFor,
  parProfit,
  sectionsOf,
  tidyCasingPoints,
  type PlanChoices,
} from '../sim/plan';
import { formatter, num, type Formatter, type Units } from './format';
import { wellName } from '../game/wellname';

export const BITS: readonly BitType[] = ['pdc', 'tricone'];

/** A bit or contract card: a name, a one-line trade-off and a number to compare. */
export interface PlanCard {
  id: string;
  title: string;
  note: string;
  figure: string;
  picked: boolean;
}

export interface PlanSectionView {
  text: string;
  level: 'ok' | 'warn' | 'danger';
  /** A warning under the line, if the planned mud breaks the rock. */
  note: string | null;
}

export interface PlanView {
  well: string;
  facts: string;
  /** The surface shoe's label on the chart. */
  shoe: string;
  presets: { default: boolean; noCasing: boolean };
  /** The casing marker: where it is (null with no casing), and how far it may go. */
  marker: {
    ft: number | null;
    restFt: number;
    minFt: number;
    maxFt: number;
    stepFt: number;
    /** Said by a screen reader. */
    text: string;
    /** On the handle itself: the depth, or Add casing. */
    short: string;
  };
  casingLine: string;
  sections: PlanSectionView[];
  bits: PlanCard[];
  /** Water-based or oil-based mud: empty where the region offers only water-based. */
  muds: PlanCard[];
  contracts: PlanCard[];
  rows: [string, string][];
  /** True when the plan loses money even at par. */
  profitLow: boolean;
  budgetNote: string;
}

function hours(h: number): string {
  return t('plan.hours', { hours: num(h, 1) });
}

function same(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Where the marker sits when there is no casing: the well's own point, or halfway down. */
function restingFt(well: WellSpec): number {
  const own = tidyCasingPoints(well, well.casingPoints)[0];
  if (own !== undefined) return own;
  const { minFt, maxFt, stepFt } = casingRange(well);
  return Math.round((minFt + maxFt) / 2 / stepFt) * stepFt;
}

function sectionText(f: Formatter, well: WellSpec, choices: PlanChoices): PlanSectionView[] {
  return sectionsOf(well, choices.casingPoints).map((s) => {
    const kick = Number.isFinite(s.kickBbl)
      ? `${f.full(f.volume, s.kickBbl)}${s.level === 'ok' ? '' : `, ${tDynamic(`plan.section.${s.level}`)}`}`
      : t('plan.section.anyKick');
    return {
      text: t('plan.section', {
        from: f.full(f.depth, s.shoeFt),
        to: f.full(f.depth, s.baseFt),
        mud: f.full(f.density, s.mudPpg),
        kick,
      }),
      level: Number.isFinite(s.kickBbl) ? s.level : 'ok',
      note: s.mudOverFrac ? t('plan.section.overFrac') : null,
    };
  });
}

export function planView(well: WellSpec, choices: PlanChoices, units: Units): PlanView {
  const f = formatter(units);
  const plan = makePlan(well, choices);
  const par = parFor(well, plan);
  const defaults = defaultChoices(well);
  const range = casingRange(well);
  const markerFt = plan.casingPoints[0] ?? null;

  const bits: PlanCard[] = BITS.map((bit) => {
    const p = parFor(well, { ...plan, bit });
    return {
      id: bit,
      title: `${tDynamic(`plan.bit.${bit}`)} \u00b7 ${t('plan.bit.price', { price: f.money(drilling.bit.price[bit]) })}`,
      note: tDynamic(`plan.bit.note.${bit}`),
      figure: t('plan.bit.par', {
        hours: hours(p.hours),
        bits: p.bits === 1 ? t('plan.bits.one') : t('plan.bits.many', { n: p.bits }),
      }),
      picked: bit === plan.bit,
    };
  });
  // The mud system (Kelbo, 18 Dec 2026): oil-based costs more but slides
  // easier in a long lateral and leaves shale and salt alone.
  const offered = mudChoices(well);
  const muds: PlanCard[] =
    offered.length < 2
      ? []
      : offered.map((mud) => ({
          id: mud,
          title: tDynamic(`plan.mud.${mud}`),
          note: tDynamic(`plan.mud.note.${mud}`),
          figure: t('plan.mud.cost', { dollars: f.money(parFor(well, { ...plan, mud }).mudDollars) }),
          picked: mud === (plan.mud ?? 'water'),
        }));
  const contracts: PlanCard[] = offeredContracts(well).map((contract) => ({
    id: contract,
    title: tDynamic(`contract.${contract}`),
    note: tDynamic(`contract.note.${contract}`),
    figure: t('plan.contract.profit', { profit: f.money(parProfit(well, makePlan(well, { ...plan, contract }))) }),
    picked: contract === plan.contract,
  }));

  const consumables = par.bitDollars + par.mudDollars + par.casingDollars;
  const operatorPays = plan.contract === 'daywork';
  let fee: string;
  switch (plan.contract) {
    case 'daywork':
      fee = t('plan.fee.daywork', { rate: f.money(plan.rate), fee: f.money(plan.rate * plan.parHours) });
      break;
    case 'footage':
      fee = t('plan.fee.footage', { rate: f.moneyPerDepth(plan.rate), fee: f.money(plan.budget) });
      break;
    case 'turnkey':
      fee = t('plan.fee.turnkey', { fee: f.money(plan.rate) });
      break;
  }
  const profit = parProfit(well, plan);

  return {
    well: t('plan.well', { well: wellName(well), region: tDynamic(`region.${well.region}`) }),
    facts: well.path
      ? t('plan.factsHorizontal', {
          kop: f.full(f.depth, well.path.kopFt),
          lateral: f.full(f.depth, well.path.lateralFt),
          td: f.full(f.depth, well.tdFt),
          shoe: f.full(f.depth, well.shoeFt),
          mud: f.full(f.density, well.startMudPpg),
        })
      : t('plan.facts', {
          td: f.full(f.depth, well.tdFt),
          shoe: f.full(f.depth, well.shoeFt),
          mud: f.full(f.density, well.startMudPpg),
        }),
    shoe: t('plan.shoe', { depth: f.full(f.depth, well.shoeFt) }),
    presets: {
      default:
        plan.contract === defaults.contract &&
        plan.bit === defaults.bit &&
        same(plan.casingPoints, tidyCasingPoints(well, defaults.casingPoints)),
      noCasing: plan.casingPoints.length === 0,
    },
    marker: {
      ft: markerFt,
      restFt: restingFt(well),
      ...range,
      text: markerFt === null ? t('plan.marker.none') : t('plan.marker.at', { depth: f.full(f.depth, markerFt) }),
      short: markerFt === null ? t('plan.marker.add') : f.full(f.depth, markerFt),
    },
    casingLine:
      plan.casingPoints.length === 0
        ? t('plan.casing.none')
        : t('plan.casing.at', { depth: plan.casingPoints.map((ft) => f.full(f.depth, ft)).join(', ') }),
    sections: sectionText(f, well, plan),
    bits,
    muds,
    contracts,
    rows: [
      [t('plan.row.par'), hours(plan.parHours)],
      [t('plan.row.budget'), f.money(plan.budget)],
      [
        t('plan.row.consumables'),
        t(operatorPays ? 'plan.paidBy.operator' : 'plan.paidBy.sundog', { dollars: f.money(consumables) }),
      ],
      [t('plan.row.fee'), fee],
      [t('plan.row.profit'), f.money(profit)],
    ],
    profitLow: profit < 0,
    budgetNote: tDynamic(`plan.budgetNote.${plan.contract}`, {
      bonus: `${num(economy.contracts.bonusShare * 100)}%`,
    }),
  };
}

/**
 * The safety record line on the plan screen (plan v2.1, Safety and
 * incidents): days since the last lost-time incident, and the career's
 * recordables and near misses. Null in free play.
 */
export function safetyLine(career: Career | null): string | null {
  if (!career) return null;
  const { recordables, nearMisses } = career.safety;
  const days = daysSinceLostTime(career);
  const lead =
    days === null ? t('plan.safety.noLostTime') : days === 1 ? t('plan.safety.oneDay') : t('plan.safety.days', { days: num(days) });
  return t('plan.safety.line', { lead, recordables: num(recordables), nearMisses: num(nearMisses) });
}

/**
 * The sea on the plan screen for a well offshore (docs/rules/GREYBANKS.md,
 * section 3): the water depth, the sea now and the three-day outlook's
 * range, and the wave height casing and mud wait for. On the jackup, the
 * wait to expect to jack up on this location in this month too (paid when
 * the well is done, at most jackMaxHours). Null on land.
 */
export function seaLines(tour: TourState, well: WellSpec, units: Units): string[] | null {
  const region = REGIONS[well.region];
  if (!tour.sea || !region?.sea || well.waterDepthFt === undefined) return null;
  const f = formatter(units);
  const ahead = seaOutlook(tour, well, region) ?? [];
  const low = Math.min(...ahead.map((b) => b.lowFt));
  const high = Math.max(...ahead.map((b) => b.highFt));
  const limit = casingLimitFt(well.rig);
  const lines = [
    t('plan.sea', {
      water: f.full(f.depth, well.waterDepthFt),
      now: f.full(f.depth, seaNowFt(tour, well, region)),
      low: f.full(f.depth, low),
      high: f.full(f.depth, high),
    }),
  ];
  if (limit !== null) lines.push(t('plan.seaLimit', { limit: f.full(f.depth, limit) }));
  if (well.rig === 'jackup') {
    const jackHours = Math.round(expectedJackHours(region.sea, well.start.month));
    const perDay = RIGS[well.rig].dayRate * seaTuning.moveShare;
    lines.push(
      jackHours > 0
        ? t('plan.jack', {
            hours: num(jackHours),
            most: num(seaTuning.jackMaxHours),
            dollars: f.money(Math.round((jackHours / 24) * perDay)),
          })
        : t('plan.jackCalm'),
    );
  }
  return lines;
}
