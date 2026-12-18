// The well plan: par, prices, budgets and kick tolerance (src/sim/plan.ts),
// checked against plan v2's economy targets and a worked kick tolerance.

import { describe, expect, it } from 'vitest';
import economy from '../../src/data/tuning/economy.json';
import { REGIONS, RIGS, WELLS, type WellSpec } from '../../src/sim/data';
import {
  casingRange,
  defaultChoices,
  kickToleranceBbl,
  makePlan,
  markupScale,
  offeredContracts,
  parCost,
  parFor,
  parProfit,
  rigHourDollars,
  sectionsOf,
  tidyCasingPoints,
} from '../../src/sim/plan';
import { createTour } from '../../src/sim/tour';

const practice = WELLS.practice!;
const first = WELLS.first!;

describe('par', () => {
  it('puts rig time at about half a par well’s cost on the practice well (plan v2)', () => {
    const par = parFor(practice, defaultChoices(practice));
    const share = par.rigDollars / parCost(par);
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  it('prices rig time per game hour from the day rate', () => {
    expect(rigHourDollars(RIGS.single)).toBeCloseTo((12000 / 24) * economy.rigTime.scale);
  });

  it('is slower on a tricone, and faster with no intermediate casing to run', () => {
    const base = parFor(practice, defaultChoices(practice));
    expect(parFor(practice, { ...defaultChoices(practice), bit: 'tricone' }).hours).toBeGreaterThan(base.hours);
    expect(parFor(practice, { ...defaultChoices(practice), casingPoints: [] }).hours).toBeLessThan(base.hours);
  });

  it('draws a drilling curve from the start depth to TD at par time', () => {
    const par = parFor(practice, defaultChoices(practice));
    const first = par.curve[0]!;
    const last = par.curve[par.curve.length - 1]!;
    expect(first).toEqual({ hours: 0, depthFt: practice.startDepthFt });
    expect(last.depthFt).toBe(practice.tdFt);
    expect(last.hours).toBeCloseTo(par.hours, 2);
    for (let i = 1; i < par.curve.length; i++) {
      expect(par.curve[i]!.hours).toBeGreaterThanOrEqual(par.curve[i - 1]!.hours);
      expect(par.curve[i]!.depthFt).toBeGreaterThanOrEqual(par.curve[i - 1]!.depthFt);
    }
  });

  it('trips for a new bit when a long well wears one out', () => {
    // 5,500 ft of sandstone at 2% a 100 ft wears out more than one bit.
    const long: WellSpec = {
      ...practice,
      startDepthFt: 450,
      tdFt: 5950,
      casingPoints: [],
      layers: [{ rock: 'sandstone', topFt: 0, baseFt: 6000, porePpg: 8.6, fracPpg: 14, cPerm: 0 }],
    };
    expect(parFor(long, defaultChoices(long)).bits).toBeGreaterThan(1);
  });
});

describe('contracts and budgets', () => {
  const plan = (contract: 'daywork' | 'footage' | 'turnkey') => makePlan(practice, { ...defaultChoices(practice), contract });

  it('offers what the well file lists, daywork if nothing', () => {
    expect(offeredContracts(practice)).toEqual(['daywork', 'footage', 'turnkey']);
    expect(offeredContracts({ ...first, contracts: [] })).toEqual(['daywork']);
  });

  it('pays daywork at the rig cost marked up, against a budget of par plus slack', () => {
    const p = plan('daywork');
    expect(p.rate).toBeCloseTo(rigHourDollars(RIGS.single) * (1 + economy.contracts.dayworkMarkup));
    expect(p.budget).toBeCloseTo(p.parCost * (1 + economy.contracts.dayworkBudgetSlack), -1);
  });

  it('sets the footage price so a par well pays par cost plus 25% (plan v2)', () => {
    const p = plan('footage');
    const fee = p.rate * (practice.tdFt - practice.startDepthFt);
    expect(fee / p.parCost - 1).toBeCloseTo(economy.contracts.footageMarkup, 3);
    expect(parProfit(practice, p)).toBeCloseTo(fee - p.parCost, -1);
  });

  it('prices turnkey at par cost plus 30% (plan v2)', () => {
    const p = plan('turnkey');
    expect(p.rate).toBeCloseTo(p.parCost * 1.3);
    expect(p.budget).toBe(Math.round(p.rate));
  });

  it('makes every contract pay on a par well', () => {
    for (const c of ['daywork', 'footage', 'turnkey'] as const) expect(parProfit(practice, plan(c))).toBeGreaterThan(0);
  });

  it('scales every markup by the region’s markupScale (Coldspring pays a thinner margin)', () => {
    const scale = REGIONS.coldspring?.markupScale ?? 1;
    expect(scale).toBeLessThan(1);
    expect(markupScale(practice)).toBe(1);
    const thin = { ...practice, region: 'coldspring' } as WellSpec;
    const c = economy.contracts;
    const day = makePlan(thin, { ...defaultChoices(thin), contract: 'daywork' });
    expect(day.rate).toBeCloseTo(rigHourDollars(RIGS[thin.rig]) * (1 + c.dayworkMarkup * scale));
    const turn = makePlan(thin, { ...defaultChoices(thin), contract: 'turnkey' });
    expect(turn.rate).toBeCloseTo(turn.parCost * (1 + c.turnkeyMarkup * scale));
    const foot = makePlan(thin, { ...defaultChoices(thin), contract: 'footage' });
    expect(foot.budget / foot.parCost - 1).toBeCloseTo(c.footageMarkup * scale, 3);
    // The daywork bonus is scaled too.
    const fee = day.parHours * day.rate;
    expect(parProfit(thin, day)).toBeCloseTo(fee - day.parHours * rigHourDollars(RIGS[thin.rig]) + fee * c.bonusShare * scale, -1);
  });

  it('pays more for more risk: daywork least, turnkey most', () => {
    const [day, foot, turn] = (['daywork', 'footage', 'turnkey'] as const).map((c) => parProfit(practice, plan(c)));
    expect(day).toBeLessThan(foot as number);
    expect(foot).toBeLessThan(turn as number);
  });
});

describe('casing points', () => {
  it('keep clear of the shoe and TD, on 10 ft steps, in order', () => {
    const { minFt, maxFt } = casingRange(practice);
    expect(tidyCasingPoints(practice, [4793, 0, 2951, 2951])).toEqual([minFt, 2950, maxFt]);
  });

  it('are what the tour runs casing at, with the plan’s bit', () => {
    const tour = createTour('practice', 'plan', makePlan(practice, { contract: 'footage', bit: 'tricone', casingPoints: [2500] }));
    expect(tour.plan.casingPoints).toEqual([2500]);
    expect(tour.bit.type).toBe('tricone');
    expect(tour.plan.contract).toBe('footage');
  });

  it('a tour without a plan takes the well file’s', () => {
    const tour = createTour('practice', 'plain');
    expect(tour.plan.casingPoints).toEqual(practice.casingPoints);
    expect(tour.plan.contract).toBe('daywork');
  });
});

describe('kick tolerance', () => {
  // A worked example: shoe at 3,000 ft with a 14.0 ppg fracture gradient,
  // 11.0 ppg mud, a sand at 5,000 ft drilled with a 0.5 ppg kick intensity.
  //   MAASP = 3.0 x 0.052 x 3000 = 468 psi
  //   underbalance = 0.5 x 0.052 x 5000 = 130 psi
  //   h = (468 - 130) / (0.572 - 0.1) = 716.1 ft
  //   annular capacity (7.875 in hole, 4.5 in pipe) = 41.766 / 1029.4 = 0.040573 bbl/ft
  //   Boyle: 14.0 x 0.052 x 3000 / (11.5 x 0.052 x 5000) = 2184 / 2990 = 0.73043
  //   V = 716.1 x 0.040573 x 0.73043 = 21.2 bbl
  const well: WellSpec = {
    ...practice,
    region: 'nowhere',
    layers: [
      { rock: 'shale', topFt: 0, baseFt: 4900, porePpg: 9, fracPpg: 14, cPerm: 0 },
      { rock: 'sandstone', topFt: 4900, baseFt: 5000, porePpg: 10, fracPpg: 14, cPerm: 0.01 },
    ],
  };
  it('matches the worked example', () => {
    const kt = kickToleranceBbl(well, RIGS.single, { shoeFt: 3000, baseFt: 5000, mudPpg: 11, shoeFracPpg: 14 });
    expect(kt).toBeCloseTo(21.2, 1);
  });

  it('is unlimited with no permeable rock, and zero when the shoe can’t hold any kick', () => {
    expect(kickToleranceBbl(well, RIGS.single, { shoeFt: 3000, baseFt: 4800, mudPpg: 11, shoeFracPpg: 14 })).toBe(Infinity);
    expect(kickToleranceBbl(well, RIGS.single, { shoeFt: 3000, baseFt: 5000, mudPpg: 13.9, shoeFracPpg: 14 })).toBe(0);
  });

  it('shows the practice well needs its intermediate casing', () => {
    const planned = sectionsOf(practice, practice.casingPoints);
    expect(planned.map((s) => s.level)).toEqual(['warn', 'ok']);
    const none = sectionsOf(practice, []);
    expect(none).toHaveLength(1);
    expect(none[0]!.level).toBe('danger');
    expect(none[0]!.kickBbl).toBe(0);
  });

  it('plans the mud each section wants: its highest pore plus the margin', () => {
    const [, deep] = sectionsOf(practice, practice.casingPoints);
    expect(deep!.mudPpg).toBeCloseTo(11.3 + economy.par.mudOverbalancePpg, 5);
  });
});

describe('the weather in an offshore price', () => {
  it('raises a jackup footage price by the month\u2019s expected weather, more in winter, and not daywork or a land well', async () => {
    const { generateWell, templateById } = await import('../../src/sim/templates');
    const { weatherShare } = await import('../../src/sim/plan');
    const base = generateWell(templateById('greybanks-01')!, 'price');
    const winter = { ...base, start: { ...base.start, month: 12 } };
    const summer = { ...base, start: { ...base.start, month: 7 } };
    expect(weatherShare(winter)).toBeGreaterThan(weatherShare(summer));
    expect(weatherShare(summer)).toBeGreaterThanOrEqual(0);
    expect(weatherShare(winter)).toBeLessThan(0.2);
    const footage = (w: typeof base) => makePlan(w, { ...defaultChoices(w), contract: 'footage' });
    const cost = makePlan(winter, { ...defaultChoices(winter), contract: 'footage' }).parCost;
    const m = economy.contracts.footageMarkup;
    expect(footage(winter).budget).toBeCloseTo(cost * (1 + weatherShare(winter)) * (1 + m * markupScale(winter)), 0);
    expect(weatherShare(WELLS.practice!)).toBe(0);
  });
});
