// The well plan (plan v2, "Plan screen" and "Money and reputation"): the
// choices made before spudding (contract, bit, casing points) and what they
// work out to: par time, the par well's cost, what Sundog is paid, the
// budget, the mud each section wants and its kick tolerance.
//
// Everything here reads the forecast (the well file), never the truth: it is
// what the operator and the plan screen know before the bit turns.
//
// Pure: no DOM, no clock, no Math.random. Every number is in
// src/data/tuning/economy.json or the other tuning files.

import casingTuning from '../data/tuning/casing.json';
import drill from '../data/tuning/drilling.json';
import economy from '../data/tuning/economy.json';
import { REGIONS, RIGS, canFlow, layerAt, tvdOfMd, type BitType, type RigSpec, type WellLayer, type WellSpec } from './data';
import { bitWearPct, ropFtPerHr } from './drilling';
import { expectedWeatherShare } from './sea';
import { annulusCapacityBblPerFt, hydrostaticPsi, maaspPsi } from './well';

export const CONTRACTS = ['daywork', 'footage', 'turnkey'] as const;
export type ContractType = (typeof CONTRACTS)[number];

/** What the player picks on the plan screen. */
/** The mud system: water-based, or oil-based where the region offers it (regions.json oilMud). */
export type MudSystem = 'water' | 'oil';

export interface PlanChoices {
  contract: ContractType;
  bit: BitType;
  /** Intermediate casing points, ft, shallowest first (production casing at TD isn't one). */
  casingPoints: number[];
  /** Oil-based or water-based mud (absent: water-based, as every plan before save version 14). */
  mud?: MudSystem;
}

/** A plan as the tour carries it: the choices and what they were priced at. */
export interface TourPlan extends PlanChoices {
  /** Rig time an expert crew would need for this plan, game hours. */
  parHours: number;
  /** A par well's cost: rig time at Sundog's rig cost plus bits, mud and casing, dollars. */
  parCost: number;
  /**
   * What Sundog is paid: daywork, dollars per game hour of rig time; footage,
   * dollars per foot drilled; turnkey, dollars for the finished well.
   */
  rate: number;
  /**
   * The budget in the top strip, dollars. Daywork: the operator's budget for
   * the well (over it, the bonus goes). Footage and turnkey: the fee at TD,
   * so spending past it loses money.
   */
  budget: number;
}

/** A point on the par drilling curve: where an expert crew would be, and when. */
export interface ParPoint {
  hours: number;
  depthFt: number;
}

export interface Par {
  hours: number;
  /** Bits used, the first included. */
  bits: number;
  bitDollars: number;
  mudDollars: number;
  casingDollars: number;
  rigDollars: number;
  /** Depth against time for the report's drilling curve (actual against par). */
  curve: ParPoint[];
}

/** One open-hole section: from a shoe down to the next casing point or TD. */
export interface Section {
  shoeFt: number;
  baseFt: number;
  /** The mud the plan carries here: the section's highest forecast pore plus the margin, ppg. */
  mudPpg: number;
  /** The forecast fracture pressure at the shoe, ppg (what MAASP is worked from). */
  shoeFracPpg: number;
  /** Kick tolerance, bbl (0: can't take a kick at all; Infinity: no permeable rock here). */
  kickBbl: number;
  level: 'ok' | 'warn' | 'danger';
  /** The planned mud is heavier than the weakest rock below the shoe: losses are certain. */
  mudOverFrac: boolean;
}

/** Rig time, dollars per game hour (Sundog's own cost of running the rig). */
export function rigHourDollars(rig: RigSpec): number {
  return (rig.dayRate / 24) * economy.rigTime.scale;
}

/** The mud systems the plan screen offers on a well: oil-based only where its region has it. */
export function mudChoices(well: WellSpec): MudSystem[] {
  return REGIONS[well.region]?.oilMud ? ['water', 'oil'] : ['water'];
}

/** The plan the well file suggests: its first contract, its bit and its casing points. */
export function defaultChoices(well: WellSpec): PlanChoices {
  return { contract: offeredContracts(well)[0] ?? 'daywork', bit: well.bit, casingPoints: [...well.casingPoints] };
}

/** The contracts this well is offered on. */
export function offeredContracts(well: WellSpec): ContractType[] {
  return well.contracts && well.contracts.length > 0 ? [...well.contracts] : ['daywork'];
}

/**
 * Where the casing-point marker may go, ft: clear of the shoe and TD. On a
 * directional well casing goes in the straight hole above the kickoff point
 * (the curve and the lateral are one open-hole section).
 */
export function casingRange(well: WellSpec): { minFt: number; maxFt: number; stepFt: number } {
  const m = economy.casingMarker;
  const bottom = well.path ? well.path.kopFt : well.tdFt;
  return { minFt: well.shoeFt + m.clearFt, maxFt: bottom - m.clearFt, stepFt: m.stepFt };
}

/** Casing points tidied: inside the marker's range, on its steps, in order, no repeats. */
export function tidyCasingPoints(well: WellSpec, points: readonly number[]): number[] {
  const { minFt, maxFt, stepFt } = casingRange(well);
  const tidy = points
    .filter((ft) => Number.isFinite(ft))
    .map((ft) => Math.min(maxFt, Math.max(minFt, Math.round(ft / stepFt) * stepFt)));
  return [...new Set(tidy)].sort((a, b) => a - b);
}

function permeable(layer: WellLayer): boolean {
  return canFlow(layer);
}

/** The layers that reach into an interval of hole. */
function layersIn(well: WellSpec, topFt: number, baseFt: number): WellLayer[] {
  return well.layers.filter((l) => l.baseFt > topFt && l.topFt < baseFt);
}

/**
 * The mud the plan carries between two depths: the highest forecast pore of
 * any permeable rock there plus the overbalance margin, and never lighter
 * than the well's starting mud.
 */
export function plannedMudPpg(well: WellSpec, topFt: number, baseFt: number): number {
  const pores = layersIn(well, topFt, baseFt).filter(permeable).map((l) => l.porePpg);
  const need = pores.length > 0 ? Math.max(...pores) + economy.par.mudOverbalancePpg : 0;
  return Math.round(Math.max(well.startMudPpg, need) * 10) / 10;
}

/**
 * The size of the hole the bit is in, in. A rig that drills three sizes (the
 * triple: docs/rules/COLDSPRING.md, section 2) drills its intermediate hole
 * from the surface shoe until the first planned casing is set, then the main
 * hole. The annulus is worked out at that one size all the way up: each
 * casing's inside is close to the next hole size down (13 3/8 in casing is
 * about 12.4 in inside, 9 5/8 in about 8.8), so the open hole and the cased
 * hole above it hold about the same per foot.
 */
export function holeInFor(rig: RigSpec, casingSet: number, casingPoints: readonly number[]): number {
  return rig.intermediateHoleIn !== undefined && casingSet === 0 && casingPoints.length > 0 ? rig.intermediateHoleIn : rig.holeIn;
}

/** The open-hole sections for a set of casing points: surface shoe to the first point, and so on to TD. */
export function sectionsOf(well: WellSpec, casingPoints: readonly number[]): Section[] {
  const points = tidyCasingPoints(well, casingPoints);
  const shoes = [well.shoeFt, ...points];
  const rig = RIGS[well.rig];
  return shoes.map((shoeFt, i) => {
    const baseFt = shoes[i + 1] ?? well.tdFt;
    // The rock and the pressures go by TVD (the section's base is MD: on a
    // directional well the last section ends at TD along the lateral).
    const baseTvd = tvdOfMd(well, baseFt);
    const mudPpg = plannedMudPpg(well, shoeFt, baseTvd);
    const shoeFracPpg = layerAt(well, shoeFt).fracPpg;
    const weakest = Math.min(shoeFracPpg, ...layersIn(well, shoeFt, baseTvd).map((l) => l.fracPpg));
    const holeIn = holeInFor(rig, i, points);
    const kickBbl = kickToleranceBbl(well, rig, { shoeFt, baseFt: baseTvd, mudPpg, shoeFracPpg, holeIn });
    const level = kickBbl <= 0 ? 'danger' : kickBbl < economy.kickTolerance.warnBbl ? 'warn' : 'ok';
    return { shoeFt, baseFt, mudPpg, shoeFracPpg, kickBbl, level, mudOverFrac: mudPpg >= weakest };
  });
}

/**
 * Kick tolerance, bbl: the largest gas kick that can be shut in and
 * circulated out of a section without the casing pressure passing MAASP.
 * The standard well-control working:
 *
 *   MAASP = (FG_shoe - MW) x 0.052 x D_shoe
 *   P_kick = (MW + KI) x 0.052 x D_kick       (KI: kick intensity, ppg)
 *   h_max = (MAASP - KI x 0.052 x D_kick) / (0.052 x MW - G_gas)   ft of gas
 *   V = h_max x annular capacity x min(1, P_frac,shoe / P_kick)
 *
 * The last factor is Boyle's law: a bubble that just fits at the shoe was
 * smaller down at the kick's pressure. Kick intensity is the section's worst
 * pore pressure (forecast plus the region's offset) over the planned mud, or
 * the tuning's minimum if the mud already covers it. Only permeable rock can
 * kick; a section without any has no limit (Infinity). The annulus is the
 * sim's: drill pipe in the section's hole (holeInFor).
 */
export function kickToleranceBbl(
  well: WellSpec,
  rig: RigSpec,
  s: { shoeFt: number; baseFt: number; mudPpg: number; shoeFracPpg: number; holeIn?: number },
): number {
  const offset = REGIONS[well.region]?.offsetPpg ?? 0;
  const kickers = layersIn(well, s.shoeFt, s.baseFt).filter(permeable);
  if (kickers.length === 0) return Infinity;
  const t = economy.kickTolerance;
  // The worst kick: the highest pore over the mud, taken at the bottom of its
  // layer in the section; at the minimum intensity, from the deepest permeable rock.
  let intensity = t.minIntensityPpg;
  let depthFt = Math.min(Math.max(...kickers.map((l) => l.baseFt)), s.baseFt);
  for (const l of kickers) {
    const ki = l.porePpg + offset - s.mudPpg;
    if (ki > intensity) {
      intensity = ki;
      depthFt = Math.min(l.baseFt, s.baseFt);
    }
  }
  const maasp = maaspPsi(s.shoeFracPpg, s.mudPpg, s.shoeFt);
  const underPsi = hydrostaticPsi(intensity, depthFt);
  const gradient = hydrostaticPsi(s.mudPpg, 1) - drill.gasGradientPsiPerFt;
  const heightFt = (maasp - underPsi) / gradient;
  if (heightFt <= 0) return 0;
  const kickPsi = hydrostaticPsi(s.mudPpg + intensity, depthFt);
  const shoeFracPsi = hydrostaticPsi(s.shoeFracPpg, s.shoeFt);
  return heightFt * annulusCapacityBblPerFt(s.holeIn ?? rig.holeIn, rig.pipeOdIn) * Math.min(1, shoeFracPsi / kickPsi);
}

/**
 * Par: the well drilled by an expert crew on this plan, with no trouble.
 * Walks the hole in small steps: drilling time from the sim's own ROP
 * formula at the expert's weight and speed, a connection every stand, a trip
 * whenever the bit is worn down, casing run and cemented at each point and
 * the leak-off test after it. Mud weight-ups are costed as the plan carries
 * heavier mud section by section.
 */
export function parFor(well: WellSpec, choices: PlanChoices): Par {
  const p = economy.par;
  const rig = RIGS[well.rig];
  const sections = sectionsOf(well, choices.casingPoints);
  let hours = 0;
  let depth = well.startDepthFt;
  let life = 100;
  let bits = 1;
  const oil = choices.mud === 'oil';
  const oilMud = drill.mud.oil;
  // An oil-based system is built whole at spud.
  let mudDollars = oil ? drill.mud.activeSystemBbl * oilMud.systemDollarsPerBbl : 0;
  let casingDollars = 0;
  let mud = well.startMudPpg;
  let sinceStand = 0;
  const curve: ParPoint[] = [{ hours: 0, depthFt: depth }];
  const mark = (): void => {
    curve.push({ hours: Math.round(hours * 1000) / 1000, depthFt: Math.round(depth) });
  };
  for (const [i, s] of sections.entries()) {
    if (i > 0) {
      // Casing at the top of this section: trip out, run it, cement, trip in; then the leak-off test.
      const c = casingTuning;
      hours += (s.shoeFt / 1000) * (drill.bit.tripHoursPer1000Ft + c.runHoursPer1000Ft) + c.cementHours;
      hours += c.leakOffMinutes / 60;
      casingDollars += s.shoeFt * c.dollarsPerFt + c.cementJobDollars;
      mark();
    }
    if (s.mudPpg > mud) {
      mudDollars += (s.mudPpg - mud) * drill.mud.activeSystemBbl * drill.mud.weightUpDollarsPerPpgBbl * (oil ? oilMud.weightUpFactor : 1);
      mud = s.mudPpg;
    }
    while (depth < s.baseFt - 1e-6) {
      const ft = Math.min(p.stepFt, s.baseFt - depth);
      // Rock by TVD; a directional expert lands in the target, so the plan's path is par's.
      const layer = layerAt(well, tvdOfMd(well, depth + ft / 2));
      const overbalancePsi = Math.max(0, hydrostaticPsi(mud - layer.porePpg, tvdOfMd(well, depth + ft)));
      const rop = ropFtPerHr({
        rock: layer.rock,
        bit: choices.bit,
        wobKlb: p.wobKlb,
        rpm: p.rpm,
        bitLifePct: life,
        overbalancePsi,
        holePct: 100,
        hard: layer.hard,
      });
      hours += ft / rop;
      depth += ft;
      life -= bitWearPct({ rock: layer.rock, bit: choices.bit, wobKlb: p.wobKlb, rpm: p.rpm, feet: ft, hard: layer.hard });
      sinceStand += ft;
      if (sinceStand >= rig.standFt - 1e-6 && depth < well.tdFt - 1e-6) {
        sinceStand -= rig.standFt;
        hours += rig.connectionMinutes / 60;
      }
      if (life <= p.bitChangeAtPct && depth < well.tdFt - 1e-6) {
        hours += (depth / 1000) * drill.bit.tripHoursPer1000Ft;
        life = 100;
        bits += 1;
        mark();
      }
      if (Math.round(depth) % 100 === 0) mark();
    }
  }
  mark();
  const rigDollars = hours * rigHourDollars(rig);
  return { hours, bits, bitDollars: bits * drill.bit.price[choices.bit], mudDollars, casingDollars, rigDollars, curve };
}

/** A par well's cost: rig time plus bits, mud and casing, dollars. */
export function parCost(par: Par): number {
  return par.rigDollars + par.bitDollars + par.mudDollars + par.casingDollars;
}

/** The region's scale on the contract markups and the daywork bonus (regions.json markupScale; 1 if not set). */
export function markupScale(well: WellSpec): number {
  return REGIONS[well.region]?.markupScale ?? 1;
}

/** The share of a well's time the weather should take offshore (0 on land). */
export function weatherShare(well: WellSpec): number {
  const sea = REGIONS[well.region]?.sea;
  return sea ? expectedWeatherShare(well.rig, sea, well.start.month) : 0;
}

/** The plan priced: par, what Sundog is paid and the budget. */
export function makePlan(well: WellSpec, choices: PlanChoices): TourPlan {
  const c = economy.contracts;
  const m = markupScale(well);
  const mud: MudSystem = choices.mud === 'oil' && mudChoices(well).includes('oil') ? 'oil' : 'water';
  const tidy: PlanChoices = { ...choices, casingPoints: tidyCasingPoints(well, choices.casingPoints), mud };
  const par = parFor(well, tidy);
  const cost = parCost(par);
  // The operator prices footage and turnkey on a water-based plan: oil-based
  // mud is Sundog's choice and Sundog's cost there (on daywork the operator
  // pays the mud, so the daywork budget follows the plan as picked).
  // Offshore, the operator's footage and turnkey prices also allow for the
  // weather the month should bring (docs/rules/GREYBANKS.md, section 4).
  const priced = (tidy.mud === 'oil' ? parCost(parFor(well, { ...tidy, mud: 'water' })) : cost) * (1 + weatherShare(well));
  const footageFt = Math.max(1, well.tdFt - well.startDepthFt);
  let rate: number;
  let budget: number;
  switch (tidy.contract) {
    case 'daywork':
      rate = rigHourDollars(RIGS[well.rig]) * (1 + c.dayworkMarkup * m);
      budget = cost * (1 + (well.budgetSlack ?? c.dayworkBudgetSlack));
      break;
    case 'footage':
      budget = priced * (1 + c.footageMarkup * m);
      rate = budget / footageFt;
      break;
    case 'turnkey':
      rate = priced * (1 + c.turnkeyMarkup * m);
      budget = rate;
      break;
  }
  return { ...tidy, parHours: par.hours, parCost: cost, rate, budget: Math.round(budget) };
}

/**
 * What Sundog would make on a par well with this plan, dollars: the
 * estimated profit on the plan screen. Daywork: the markup on par rig time
 * plus the bonus. Footage and turnkey: the fee less the par cost.
 */
export function parProfit(well: WellSpec, plan: TourPlan): number {
  if (plan.contract === 'daywork') {
    const fee = plan.parHours * plan.rate;
    const rig = plan.parHours * rigHourDollars(RIGS[well.rig]);
    return fee - rig + fee * economy.contracts.bonusShare * markupScale(well);
  }
  return plan.budget - plan.parCost;
}
