// Frostbank and the Arctic winter rig (docs/rules/FROSTBANK.md;
// src/sim/arctic.ts), with the rules page's worked examples.

import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/sim/rng';
import {
  chillToward,
  chokePlugPct,
  coldFactor,
  dayOfYear,
  daysLeft,
  deadlineDay,
  drawSeason,
  drawStartDay,
  forecastSeason,
  gelLeftPsi,
  gelPsi,
  groundSettles,
  hydrateCuttingsGasBbl,
  hydrateStableF,
  hydrateWallGasBblPerHour,
  monthDay,
  permafrostTempF,
  pluggedOpening,
  roadGone,
  roadSoftening,
  startStillSlow,
  thawCementFactor,
  thawPctPerHour,
  thawVelocityFactor,
} from '../../src/sim/arctic';

describe('the frozen ground', () => {
  it('runs from 14 °F at surface to 32 °F at the permafrost base', () => {
    expect(permafrostTempF(0, 14, 1600, 0.9)).toBe(14);
    expect(permafrostTempF(800, 14, 1600, 0.9)).toBe(23);
    expect(permafrostTempF(1600, 14, 1600, 0.9)).toBe(32);
  });

  it('puts a 12,000 ft well at about 126 °F', () => {
    expect(permafrostTempF(12000, 14, 1600, 0.9)).toBeCloseTo(125.6, 6);
  });
});

describe('the ice road', () => {
  it('counts days of the year', () => {
    expect(dayOfYear(1, 5)).toBe(5);
    expect(dayOfYear(4, 15)).toBe(105);
    expect(monthDay(105)).toEqual({ month: 4, day: 15 });
    expect(monthDay(1)).toEqual({ month: 1, day: 1 });
  });

  it('forecasts 5 January to 15 April, with the rig out three days before', () => {
    expect(forecastSeason()).toEqual({ openDay: 5, softDay: 105 });
    expect(deadlineDay(forecastSeason())).toBe(102);
  });

  it('draws a true season within a week of the forecast, the same from the same seed', () => {
    for (let i = 0; i < 300; i++) {
      const s = drawSeason(Rng.fromSeed(`season${i}`));
      expect(Math.abs(s.softDay - 105)).toBeLessThanOrEqual(7);
      expect(Math.abs(s.openDay - 5)).toBeLessThanOrEqual(7);
    }
    expect(drawSeason(Rng.fromSeed('a'))).toEqual(drawSeason(Rng.fromSeed('a')));
  });

  it('starts an offer with 1.4 to 3 times par left on the forecast', () => {
    for (let i = 0; i < 200; i++) {
      const start = drawStartDay(10, Rng.fromSeed(`start${i}`));
      const left = daysLeft(forecastSeason(), start);
      expect(left).toBeGreaterThanOrEqual(14 - 1e-9);
      expect(left).toBeLessThanOrEqual(30 + 1e-9);
    }
  });

  it('never starts before the road opens, even on a long well', () => {
    expect(drawStartDay(80, Rng.fromSeed('long'))).toBe(5);
  });

  it('warns ten days before the road goes soft, and closes it three days before', () => {
    const s = { openDay: 5, softDay: 100 };
    expect(roadSoftening(s, 89)).toBe(false);
    expect(roadSoftening(s, 90)).toBe(true);
    expect(roadGone(s, 96)).toBe(false);
    expect(roadGone(s, 97)).toBe(true);
  });
});

describe('permafrost', () => {
  it('thaws about 8% an hour with 45 °F mud and not at all with chilled mud', () => {
    expect(thawPctPerHour(45)).toBeCloseTo(7.8, 9);
    expect(thawPctPerHour(28)).toBe(0);
  });

  it('washes out the hole, weakens the cement and settles the ground', () => {
    expect(thawVelocityFactor(0)).toBe(1);
    expect(thawVelocityFactor(50)).toBe(0.75);
    expect(thawCementFactor(40)).toBe(2);
    expect(groundSettles(69)).toBe(false);
    expect(groundSettles(70)).toBe(true);
  });

  it('chills the flowline to 28 °F over about 20 minutes', () => {
    const after = chillToward(45, 28, 20);
    expect(after).toBeLessThan(28 + 0.06 * 17);
    expect(chillToward(45, 28, 0)).toBe(45);
  });
});

describe('gas hydrates', () => {
  it('stay stable warmer under more pressure', () => {
    expect(hydrateStableF(500)).toBe(34);
    expect(hydrateStableF(1500)).toBe(40);
  });

  it('give off gas from the wall when the mud is warmer than that, and none when chilled', () => {
    expect(hydrateWallGasBblPerHour(45, 1000)).toBeCloseTo(2 * (45 - 37), 9);
    expect(hydrateWallGasBblPerHour(28, 1000)).toBe(0);
    expect(hydrateCuttingsGasBbl(100)).toBeCloseTo(30, 9);
  });

  it('plug the choke 2% a minute in the cold, half that with a heated choke house', () => {
    expect(chokePlugPct(0, 10, true, 10, false, false)).toBe(20);
    expect(chokePlugPct(0, 10, true, 10, true, false)).toBe(10);
    expect(chokePlugPct(20, 10, true, 40, false, false)).toBe(20);
    expect(chokePlugPct(20, 10, false, 10, false, false)).toBe(20);
    expect(pluggedOpening(0.5, 20)).toBeCloseTo(0.4, 9);
  });

  it('clear with glycol over 2 minutes', () => {
    expect(chokePlugPct(60, 1, true, 10, false, true)).toBe(10);
    expect(chokePlugPct(60, 2, true, 10, false, true)).toBe(0);
  });
});

describe('cold starts and the cold', () => {
  it('needs about 290 psi to break the gel at 10,000 ft after two hours off at −25 °F', () => {
    expect(gelPsi(10000, 120, -25)).toBeCloseTo(120 * 2.425, 6);
    expect(gelPsi(10000, 60, -25)).toBeCloseTo(60 * 2.425, 6);
    expect(gelPsi(10000, 120, 40)).toBe(120);
    expect(gelPsi(10000, 0, -25)).toBe(0);
  });

  it('fades over one string volume, and a slow start halves it', () => {
    expect(gelLeftPsi(290, 0, false)).toBe(290);
    expect(gelLeftPsi(290, 0.5, false)).toBe(145);
    expect(gelLeftPsi(290, 0, true)).toBe(145);
    expect(gelLeftPsi(290, 1.2, false)).toBe(0);
  });

  it('counts a start as slow only while the pumps stay under 30% for 2 minutes', () => {
    expect(startStillSlow(true, 0.25, 1)).toBe(true);
    expect(startStillSlow(true, 0.6, 1)).toBe(false);
    expect(startStillSlow(true, 1, 3)).toBe(true);
    expect(startStillSlow(false, 0.1, 1)).toBe(false);
  });

  it('makes outside work riskier under −22 °F, never inside the enclosure', () => {
    expect(coldFactor(-30, true)).toBe(1.3);
    expect(coldFactor(-30, false)).toBe(1);
    expect(coldFactor(-10, true)).toBe(1);
  });
});
