// What a well pays: daywork, footage and turnkey settled for a well handed
// over, a well lost and a well over budget, and the reputation that goes
// with them (src/game/economy.ts).

import { describe, expect, it } from 'vitest';
import economy from '../../src/data/tuning/economy.json';
import { settle } from '../../src/game/economy';
import { WELLS } from '../../src/sim/data';
import { defaultChoices, makePlan, parProfit, rigHourDollars, type ContractType } from '../../src/sim/plan';
import { createPath } from '../../src/sim/path';
import { createTour, type TourState } from '../../src/sim/tour';
import { RIGS } from '../../src/sim/data';
import type { KickRecord } from '../../src/sim/kill';

const practice = WELLS.practice!;

/** A tour finished exactly at par, with par's costs. */
function atPar(contract: ContractType, how: 'done' | 'lost' = 'done'): TourState {
  const plan = makePlan(practice, { ...defaultChoices(practice), contract });
  const tour = createTour('practice', 'econ', plan);
  tour.seconds = plan.parHours * 3600;
  tour.money.rig = plan.parHours * rigHourDollars(RIGS.single);
  tour.money.bits = plan.parCost - tour.money.rig; // the rest of par cost as consumables
  tour.money.mud = 0;
  tour.money.casing = 0;
  tour.holeDepthFt = practice.tdFt;
  if (how === 'done') tour.mode = 'done';
  else {
    tour.mode = 'lost';
    tour.lost = { reason: 'bop', atSeconds: tour.seconds };
  }
  return tour;
}

const kick = (sizeBbl: number, good: boolean): KickRecord => ({
  shutInAt: 0,
  sizeBbl,
  sidppPsi: 100,
  sicpPsi: 150,
  maxCasingPsi: 200,
  maaspPsi: good ? 500 : 100,
  method: 'waitWeight',
  deadAt: 10,
  openedAt: 20,
  openedLive: false,
});

describe('settling a well', () => {
  it('pays what the plan screen estimated for a par well, on every contract', () => {
    for (const c of ['daywork', 'footage', 'turnkey'] as const) {
      const tour = atPar(c);
      expect(settle(tour).profit).toBeCloseTo(parProfit(practice, tour.plan), -1);
    }
  });

  it('pays daywork’s rig hours even on a lost well, without the bonus', () => {
    const s = settle(atPar('daywork', 'lost'));
    expect(s.outcome).toBe('lost');
    expect(s.fee).toBeGreaterThan(0);
    expect(s.bonus).toBe(0);
    expect(s.consumablesPaidBy).toBe('operator');
  });

  it('charges the rig repairs after a blowout, so a lost daywork well costs money (balance bot, 17 Dec 2026)', () => {
    const s = settle(atPar('daywork', 'lost'));
    expect(s.costs.repairs).toBe(RIGS.single.price * economy.blowout.repairShare);
    expect(s.profit).toBeLessThan(0);
    expect(settle(atPar('daywork')).costs.repairs).toBe(0);
  });

  it('pays daywork hours past the budget at rig cost, so a slow well never beats a clean one', () => {
    const clean = atPar('daywork');
    const slow = atPar('daywork');
    // Twice par: the rig ran twice as long, with the same consumables.
    slow.seconds *= 2;
    slow.money.rig *= 2;
    const budgetHours = clean.plan.parHours * (1 + economy.contracts.dayworkBudgetSlack);
    const cost = clean.plan.rate / (1 + economy.contracts.dayworkMarkup);
    expect(settle(slow).fee).toBeCloseTo(budgetHours * clean.plan.rate + (2 * clean.plan.parHours - budgetHours) * cost, 3);
    expect(settle(slow).profit).toBeLessThan(settle(clean).profit);
  });

  it('loses the daywork bonus over budget', () => {
    const tour = atPar('daywork');
    expect(settle(tour).bonus).toBeGreaterThan(0);
    tour.money.mud = tour.plan.budget; // way over
    expect(settle(tour).bonus).toBe(0);
  });

  it('pays nothing for a lost footage or turnkey well, and Sundog still pays the costs', () => {
    for (const c of ['footage', 'turnkey'] as const) {
      const s = settle(atPar(c, 'lost'));
      expect(s.fee).toBe(0);
      expect(s.profit).toBeLessThan(0);
      expect(s.consumablesPaidBy).toBe('sundog');
    }
  });

  it('pays turnkey only at handover; footage by the foot as it goes', () => {
    const t = atPar('turnkey');
    t.mode = 'drilling';
    expect(settle(t).fee).toBe(0);
    const f = atPar('footage');
    f.mode = 'drilling';
    f.holeDepthFt = practice.startDepthFt + 1000;
    expect(settle(f).fee).toBeCloseTo(1000 * f.plan.rate);
  });
});

describe('reputation', () => {
  const r = economy.reputation;
  it('gives a clean well under par its +4 and +2', () => {
    const s = settle(atPar('daywork'));
    expect(s.reputation.reasons.map((x) => x.id)).toEqual(['cleanWell', 'underPar']);
    expect(s.reputation.change).toBe(r.cleanWell + r.underPar);
  });

  it('counts kicks: +3 for a clean kill, -5 for one over 25 bbl, and a write-up spoils the clean well', () => {
    const tour = atPar('footage');
    tour.seconds += 3600 * 100; // well over par
    tour.kicks = [kick(4, true), kick(30, false)];
    const s = settle(tour);
    expect(s.reputation.reasons.map((x) => x.id)).toEqual(['kickKilledCleanly', 'bigKick']);
    expect(s.reputation.change).toBe(r.kickKilledCleanly + r.bigKick);
  });

  it('adds +2 for a lateral kept 90% in zone and takes 3 under 70% (Fireweed)', () => {
    const tour = atPar('daywork');
    tour.path = { ...createPath(0), lateralFt: 1000, inZoneFt: 950 };
    expect(settle(tour).reputation.reasons.map((x) => x.id)).toEqual(['cleanWell', 'underPar', 'inZone']);
    tour.path.inZoneFt = 800; // between the bars: nothing either way
    expect(settle(tour).reputation.reasons.map((x) => x.id)).toEqual(['cleanWell', 'underPar']);
    tour.path.inZoneFt = 600;
    const s = settle(tour);
    expect(s.reputation.reasons.map((x) => x.id)).toEqual(['cleanWell', 'underPar', 'outOfZone']);
    expect(s.reputation.change).toBe(r.cleanWell + r.underPar + r.outOfZone);
  });

  it('takes 30 for a lost well', () => {
    const s = settle(atPar('turnkey', 'lost'));
    expect(s.reputation.reasons.map((x) => x.id)).toEqual(['blowout']);
    expect(s.reputation.change).toBe(r.blowout);
  });
});

describe('weather days offshore (docs/rules/GREYBANKS.md, section 4)', () => {
  /** A par well plus a day waiting on weather (a fake sea: settle only reads the wait). */
  function withWeather(contract: ContractType): TourState {
    const tour = atPar(contract);
    const rigHour = rigHourDollars(RIGS.single);
    tour.seconds += 24 * 3600;
    tour.money.rig += 24 * rigHour;
    tour.sea = { sea: { block: 0, prevX: 0, x: [0], fc: [0] }, waitingFor: null, waitSeconds: 24 * 3600, craneBbl: 0 };
    return tour;
  }

  it('pays daywork weather hours at cost, outside the budget, par and bonus', () => {
    const clean = settle(atPar('daywork'));
    const wet = settle(withWeather('daywork'));
    const dayAtCost = 24 * rigHourDollars(RIGS.single);
    expect(wet.fee - clean.fee).toBeCloseTo(dayAtCost, 0);
    // The day's rig cost is paid back exactly: profit unchanged, bonus kept, still under par.
    expect(wet.profit).toBeCloseTo(clean.profit, 0);
    expect(wet.bonus).toBeCloseTo(clean.bonus, 0);
    expect(wet.reputation.reasons.some((r) => r.id === 'underPar')).toBe(true);
  });

  it('leaves footage weather on Sundog', () => {
    const clean = settle(atPar('footage'));
    const wet = settle(withWeather('footage'));
    expect(wet.fee).toBe(clean.fee);
    expect(wet.profit).toBeCloseTo(clean.profit - 24 * rigHourDollars(RIGS.single), 0);
  });
});
