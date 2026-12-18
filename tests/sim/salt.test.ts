// Salt, heat and oil-based mud (docs/rules/OSSARA.md, sections 3 and 4, and
// Kelbo's oil-mud pick, 18 Dec 2026): the formulas, then tours on a
// hand-made well with a thick salt (tests/sim/helpers/salt.ts).

import { afterEach, describe, expect, it } from 'vitest';
import drilling from '../../src/data/tuning/drilling.json';
import heatTuning from '../../src/data/tuning/heat.json';
import saltTuning from '../../src/data/tuning/salt.json';
import { forgetSavedWells, useSavedWell, wellById } from '../../src/sim/data';
import { flowlineF, mwdLimitF, newHeat, settleF, staticF, stepBottomF, updateCrewHeat, updateMwd } from '../../src/sim/heat';
import { defaultChoices, makePlan, mudChoices, parCost, parFor } from '../../src/sim/plan';
import {
  creepPctPerHour,
  newSalt,
  openSaltFt,
  saltDragPct,
  saltHoldPpg,
  tightOnConnection,
  updateSalt,
  washoutCementFactor,
  washoutFlowFactor,
} from '../../src/sim/salt';
import { createTour, dragPct, holePct, rigOf, sectionReading, step, type Inputs, type TourState } from '../../src/sim/tour';
import { LATERAL } from './helpers/lateral';
import { SALT } from './helpers/salt';

afterEach(() => forgetSavedWells());

describe('salt', () => {
  it('holds still at 14.5 ppg at 200 °F, 0.02 ppg more a degree', () => {
    expect(saltHoldPpg(200)).toBeCloseTo(14.5, 9);
    expect(saltHoldPpg(170)).toBeCloseTo(13.9, 9);
    expect(saltHoldPpg(250)).toBeCloseTo(15.5, 9);
  });

  it('creeps 2% an hour for every ppg the mud is short, none at or over the hold', () => {
    expect(creepPctPerHour(14, 12)).toBeCloseTo(4, 9);
    expect(creepPctPerHour(14, 14)).toBe(0);
    expect(creepPctPerHour(14, 15)).toBe(0);
  });

  it('only counts salt that is open below the shoe and above the bit', () => {
    expect(openSaltFt(SALT, 6000, 7990)).toBeNull();
    expect(openSaltFt(SALT, 6000, 8400)).toBe(8400);
    expect(openSaltFt(SALT, 6000, 9800)).toBe(9500);
    // Casing set under the salt's base ends it.
    expect(openSaltFt(SALT, 9600, 9800)).toBeNull();
  });

  it('closes in with the pipe still, reams out at 60 rpm with the pumps on, and casing ends it', () => {
    const salt = newSalt();
    const base = { shoeFt: 6000, deepestOpenFt: 9500, gradientPer100Ft: 1.1, mudPpg: 10, gpm: 600, saltDrilledFt: 0, oilMud: false };
    const creep = creepPctPerHour(saltHoldPpg(staticF(9500, 1.1)), 10);
    updateSalt(salt, SALT, { ...base, rpm: 0, hours: 2 });
    expect(salt.tightPct).toBeCloseTo(2 * creep, 9);
    updateSalt(salt, SALT, { ...base, rpm: saltTuning.reamRpm, hours: 0.25 });
    expect(salt.tightPct).toBeCloseTo(2 * creep + 0.25 * (creep - saltTuning.reamPctPerHour), 9);
    updateSalt(salt, SALT, { ...base, rpm: 0, gpm: 0, hours: 100 });
    expect(salt.tightPct).toBe(100);
    updateSalt(salt, SALT, { ...base, shoeFt: 9600, rpm: 0, hours: 1 });
    expect(salt).toEqual({ tightPct: 0, washoutPct: 0 });
  });

  it('washes out 5% a 100 ft drilled in water-based mud, and never in oil-based', () => {
    const water = newSalt();
    const oil = newSalt();
    const p = { shoeFt: 6000, deepestOpenFt: 8400, gradientPer100Ft: 1.1, mudPpg: 14, rpm: 120, gpm: 600, hours: 0.1, saltDrilledFt: 200 };
    updateSalt(water, SALT, { ...p, oilMud: false });
    updateSalt(oil, SALT, { ...p, oilMud: true });
    expect(water.washoutPct).toBeCloseTo(10, 9);
    expect(oil.washoutPct).toBe(0);
    // Wider hole: the mud slows (AV x 0.95) and a poor cement job is likelier (x 1.2).
    expect(washoutFlowFactor(water)).toBeCloseTo(0.95, 9);
    expect(washoutCementFactor(water)).toBeCloseTo(1.2, 9);
  });

  it('adds drag and calls tight on the connection past 10%', () => {
    expect(saltDragPct({ tightPct: 25, washoutPct: 0 })).toBeCloseTo(20, 9);
    expect(tightOnConnection({ tightPct: 10, washoutPct: 0 })).toBe(false);
    expect(tightOnConnection({ tightPct: 11, washoutPct: 0 })).toBe(true);
  });
});

describe('heat', () => {
  it('cools a quarter of the way to the flowline circulating, as the rules page works it', () => {
    // 20,000 ft at 1.3° per 100 ft: 310 °F standing still.
    const still = staticF(20000, 1.3);
    expect(still).toBeCloseTo(310, 9);
    expect(flowlineF(still)).toBeCloseTo(50 + heatTuning.flowlineShare * 260, 9);
    expect(settleF(still, true)).toBeCloseTo(still - heatTuning.coolShare * (still - flowlineF(still)), 9);
    expect(settleF(still, true)).toBeGreaterThan(260);
    expect(settleF(still, true)).toBeLessThan(280);
    expect(settleF(still, false)).toBe(still);
  });

  it('cools by its half-life with the pumps on and heats back slower with them off', () => {
    const still = 310;
    const heat = newHeat(still);
    const cool = settleF(still, true);
    stepBottomF(heat, still, 600, heatTuning.coolHalfLifeHours);
    expect(heat.bottomF).toBeCloseTo((still + cool) / 2, 9);
    stepBottomF(heat, still, 0, heatTuning.reheatHalfLifeHours);
    expect(heat.bottomF).toBeCloseTo(((still + cool) / 2 + still) / 2, 9);
    // A trickle under minGpm doesn't count as circulating.
    const before = heat.bottomF;
    stepBottomF(heat, still, heatTuning.minGpm - 1, 1);
    expect(heat.bottomF).toBeGreaterThan(before);
  });

  it('darks the MWD over its rating and brings it back 10 °F under', () => {
    expect(mwdLimitF(false)).toBe(300);
    expect(mwdLimitF(true)).toBe(350);
    const heat = newHeat(299);
    expect(updateMwd(heat, 300)).toBeNull();
    heat.bottomF = 301;
    expect(updateMwd(heat, 300)).toBe('dark');
    expect(updateMwd(heat, 300)).toBeNull();
    heat.bottomF = 291;
    expect(updateMwd(heat, 300)).toBeNull();
    heat.bottomF = 289;
    expect(updateMwd(heat, 300)).toBe('back');
    expect(heat.mwdDark).toBe(false);
  });

  it('puts the crew on the heat rule over 104 °F, off again 4 °F under', () => {
    const heat = newHeat(150);
    expect(updateCrewHeat(heat, 104)).toBeNull();
    expect(updateCrewHeat(heat, 106)).toBe('on');
    expect(updateCrewHeat(heat, 101)).toBeNull();
    expect(updateCrewHeat(heat, 99)).toBe('off');
  });
});

describe('oil-based mud on the plan', () => {
  it('is offered only where the region has it', () => {
    expect(mudChoices(SALT)).toEqual(['water', 'oil']);
    const practice = wellById('practice')!;
    expect(mudChoices(practice)).toEqual(['water']);
    // Asked for on a well that doesn't offer it, the plan stays water-based.
    expect(makePlan(practice, { ...defaultChoices(practice), mud: 'oil' }).mud).toBe('water');
  });

  it('costs the whole system at spud and more for every weight-up', () => {
    const water = parFor(SALT, { ...defaultChoices(SALT), mud: 'water' });
    const oil = parFor(SALT, { ...defaultChoices(SALT), mud: 'oil' });
    expect(oil.mudDollars).toBeGreaterThanOrEqual(water.mudDollars * drilling.mud.oil.weightUpFactor + drilling.mud.activeSystemBbl * drilling.mud.oil.systemDollarsPerBbl - 1e-6);
  });

  it('is Sundog’s cost on footage and turnkey, the operator’s on daywork', () => {
    const choices = { ...defaultChoices(SALT), mud: 'oil' as const };
    const waterCost = parCost(parFor(SALT, { ...choices, mud: 'water' }));
    const oilCost = parCost(parFor(SALT, choices));
    const turnkey = makePlan(SALT, { ...choices, contract: 'turnkey' });
    const turnkeyWater = makePlan(SALT, { ...choices, mud: 'water', contract: 'turnkey' });
    expect(turnkey.rate).toBeCloseTo(turnkeyWater.rate, 6);
    const daywork = makePlan(SALT, { ...choices, contract: 'daywork' });
    const dayworkWater = makePlan(SALT, { ...choices, mud: 'water', contract: 'daywork' });
    expect(daywork.budget).toBeGreaterThan(dayworkWater.budget);
    expect(oilCost).toBeGreaterThan(waterCost);
  });
});

describe('a tour through the salt', () => {
  const ROTATE: Inputs = { wobKlb: 30, rpm: 120, gpm: 600, mudTargetPpg: 10, chokeOpen: 0 };
  const IDLE: Inputs = { ...ROTATE, wobKlb: 0, rpm: 0, gpm: 0 };

  function tour(mud: 'water' | 'oil', seed = 'salt-1'): TourState {
    useSavedWell(SALT);
    return createTour('salt-test', seed, makePlan(SALT, { ...defaultChoices(SALT), mud }));
  }

  /** Drills on (the crew's connections taking the pipe still) until the bit passes `md`. */
  function drillTo(t: TourState, md: number, inputs: Inputs = ROTATE): void {
    for (let i = 0; i < 6 * 3600 && t.holeDepthFt < md; i++) step(t, t.mode === 'connection' ? IDLE : inputs, 1);
    expect(t.holeDepthFt).toBeGreaterThanOrEqual(md);
  }

  it('closes in on still pipe, lowers HOLE % and adds drag, and reaming opens it again', () => {
    const t = tour('oil');
    drillTo(t, 8300);
    const cleanHole = holePct(t);
    const cleanDrag = dragPct(t);
    // An hour off bottom with the pumps on and the rotary stopped.
    for (let i = 0; i < 3600; i++) step(t, { ...ROTATE, wobKlb: 0, rpm: 0 }, 1);
    expect(t.salt.tightPct).toBeGreaterThan(5);
    expect(holePct(t)).toBeLessThan(cleanHole);
    expect(dragPct(t)).toBeCloseTo(cleanDrag + saltDragPct(t.salt), 1);
    const tight = t.salt.tightPct;
    for (let i = 0; i < 900; i++) step(t, { ...ROTATE, wobKlb: 0, rpm: 80 }, 1);
    expect(t.salt.tightPct).toBeLessThan(tight);
  });

  it('says so when the crew picks up in tight salt', () => {
    const t = tour('oil');
    drillTo(t, 8100);
    t.salt.tightPct = 20;
    const next = t.nextConnectionFt;
    drillTo(t, next);
    expect(t.radio.calls.some((c) => c.key === 'radio.saltTight')).toBe(true);
  });

  it('washes out in water-based mud and not in oil-based', () => {
    const water = tour('water');
    const oil = tour('oil');
    drillTo(water, 8200);
    drillTo(oil, 8200);
    expect(water.salt.washoutPct).toBeGreaterThan(8);
    expect(oil.salt.washoutPct).toBe(0);
  });

  it('pays for the oil-based system at spud and dearer barrels after', () => {
    const water = tour('water');
    const oil = tour('oil');
    expect(water.money.mud).toBe(0);
    expect(oil.money.mud).toBeCloseTo(drilling.mud.activeSystemBbl * drilling.mud.oil.systemDollarsPerBbl, 6);
  });

  it('leaves open shale alone in oil-based mud', () => {
    // The practice well (Esker, water only) has shale open under its shoe:
    // the tour reads plan.mud, so set it by hand.
    const water = createTour('practice', 'oil-1');
    const oil = createTour('practice', 'oil-1');
    oil.plan = { ...oil.plan, mud: 'oil' };
    for (let i = 0; i < 1800; i++) {
      step(water, IDLE, 1);
      step(oil, IDLE, 1);
    }
    expect(water.hole.swellPct).toBeGreaterThan(0);
    expect(oil.hole.swellPct).toBe(0);
  });
});

describe('a tour in the heat', () => {
  it('cools the bottom while circulating, heats it with the pumps off, and starts at the static temperature', () => {
    useSavedWell(SALT);
    const t = createTour('salt-test', 'heat-1');
    const still = staticF(SALT.startDepthFt, 1.1);
    expect(t.heat.bottomF).toBeCloseTo(still, 6);
    for (let i = 0; i < 1800; i++) step(t, { wobKlb: 0, rpm: 60, gpm: 600, mudTargetPpg: 10, chokeOpen: 0 }, 1);
    expect(t.heat.bottomF).toBeLessThan(still - 1);
  });

  it('goes dark over the rating: the section gauge blanks, the DD stops calling, and a break is called a bottoms-up late', () => {
    useSavedWell(LATERAL);
    const t = createTour('lateral-test', 'heat-2');
    const ROTATE: Inputs = { wobKlb: 30, rpm: 120, gpm: 600, mudTargetPpg: 11.2, chokeOpen: 0 };
    t.heat.bottomF = 400; // far over the rating: it won't cool back in this test
    step(t, ROTATE, 1);
    expect(t.heat.mwdDark).toBe(true);
    expect(t.radio.calls.some((c) => c.key === 'radio.mwdDark')).toBe(true);
    expect(sectionReading(t)?.dark).toBe(true);
    // A break while dark is held until the cuttings come up.
    t.ropAvgFtHr = 60;
    t.heat.lateBreak = null;
    const calls = t.radio.calls.length;
    // Force a break: the next drilling step at well over twice the average.
    t.ropAvgFtHr = 51;
    for (let i = 0; i < 5 && !t.heat.lateBreak; i++) step(t, ROTATE, 1);
    expect(t.heat.lateBreak).not.toBeNull();
    expect(t.radio.calls.slice(calls).some((c) => c.key === 'radio.drillingBreak')).toBe(false);
    const at = t.heat.lateBreak!.atSeconds;
    expect(at).toBeGreaterThan(t.seconds + 60);
    while (t.seconds < at + 1) step(t, t.mode === 'connection' ? { ...ROTATE, wobKlb: 0, rpm: 0, gpm: 0 } : ROTATE, 1);
    expect(t.radio.calls.some((c) => c.key === 'radio.drillingBreakLate')).toBe(true);
    expect(t.heat.lateBreak).toBeNull();
  });

  it('makes connections longer on the heat rule', () => {
    useSavedWell(SALT);
    const t = createTour('salt-test', 'heat-3');
    const cool = rigOf(t).connectionMinutes;
    t.heat.crewHot = true;
    expect(rigOf(t).connectionMinutes).toBeCloseTo(cool * heatTuning.crewConnectionFactor, 9);
  });
});
