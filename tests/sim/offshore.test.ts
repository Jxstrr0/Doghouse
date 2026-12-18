// Offshore well control (docs/rules/GREYBANKS.md, sections 1 and 6 to 8;
// src/sim/offshore.ts): the seabed, the riser, choke line friction and riser
// margin, with the rules page's worked examples.

import { describe, expect, it } from 'vitest';
import {
  chokeLineBblPerFt,
  chokeLineFrictionPsi,
  clfExcessPsi,
  drainedPsi,
  hasRiserMargin,
  killStartCasingPsi,
  mudlineFt,
  offshoreTempF,
  riserAnnulusBblPerFt,
  riserMarginPpg,
  riserOffBhpPsi,
  riserUnloads,
} from '../../src/sim/offshore';
import { slowRateGpm } from '../../src/sim/kill';

describe('the seabed', () => {
  it('sits under the air gap and the water', () => {
    expect(mudlineFt(80, 1200)).toBe(1280);
  });

  it('puts a 20,000 ft well in 1,200 ft of water at 225 °F', () => {
    expect(offshoreTempF(20000, 1280, 38, 1.0)).toBeCloseTo(225.2, 6);
    expect(offshoreTempF(900, 1280, 38, 1.0)).toBe(38);
  });
});

describe('the riser and the choke line', () => {
  it('holds about 0.34 bbl a foot round 5.5 in pipe in a 19.5 in riser', () => {
    expect(riserAnnulusBblPerFt(5.5)).toBeCloseTo((19.5 ** 2 - 5.5 ** 2) / 1029.4, 9);
    expect(riserAnnulusBblPerFt(5.5)).toBeGreaterThan(0.33);
  });

  it('holds under a hundredth of a barrel a foot in the 3 in choke line', () => {
    expect(chokeLineBblPerFt()).toBeCloseTo(0.00874, 5);
  });

  it('adds about 66 psi of choke line friction at the slow rate in 2,000 ft of water', () => {
    const clf = chokeLineFrictionPsi(12, slowRateGpm(), mudlineFt(80, 2000));
    expect(clf).toBeGreaterThan(60);
    expect(clf).toBeLessThan(72);
    expect(chokeLineFrictionPsi(12, 0, 2080)).toBe(0);
  });

  it('holds the casing gauge at SICP minus CLF as the pumps come up', () => {
    expect(killStartCasingPsi(300, 66)).toBe(234);
    expect(killStartCasingPsi(50, 66)).toBe(0);
    expect(clfExcessPsi(50, 66)).toBe(16);
    expect(clfExcessPsi(300, 66)).toBe(0);
  });
});

describe('riser margin', () => {
  // 12 ppg pore at 15,000 ft in 1,200 ft of water, air gap 80.
  const M = mudlineFt(80, 1200);

  it('needs about 12.37 ppg to hold 12 ppg rock with the riser off', () => {
    expect(riserMarginPpg(12, 15000, 1200, M)).toBeCloseTo((180000 - 10320) / 13720, 9);
    expect(hasRiserMargin(12.3, 12, 15000, 1200, M)).toBe(false);
    expect(hasRiserMargin(12.4, 12, 15000, 1200, M)).toBe(true);
  });

  it('works out the bottom with seawater over the seabed', () => {
    const pore = 0.052 * 12 * 15000;
    expect(riserOffBhpPsi(12.4, 15000, 1200, M)).toBeGreaterThan(pore);
    expect(riserOffBhpPsi(12.3, 15000, 1200, M)).toBeLessThan(pore);
  });
});

describe('shallow gas and riser gas', () => {
  it('halves a flowing shallow sand\'s push every 20 minutes', () => {
    expect(drainedPsi(200, 0)).toBe(200);
    expect(drainedPsi(200, 20)).toBeCloseTo(100, 9);
    expect(drainedPsi(200, 40)).toBeCloseTo(50, 9);
  });

  it('unloads the riser past 10 bbl of gas near surface', () => {
    expect(riserUnloads(9)).toBe(false);
    expect(riserUnloads(11)).toBe(true);
  });
});
