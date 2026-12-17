// The fluid column: volumes balance, pressures add up, gas grows as it rises,
// and the closed well squeezes until the choke passes what comes in.

import { describe, expect, it } from 'vitest';
import {
  addAtBottom,
  annulusCapacityBbl,
  annulusLayout,
  annulusPsiAt,
  createColumn,
  deepen,
  expandGas,
  fluidLevelFt,
  gasBbl,
  influx,
  liquidBbl,
  loseAt,
  migrate,
  mud,
  normalize,
  overflowTop,
  pump,
  solveClosedWell,
  stiffnessPsiPerBbl,
  stringCapacityBbl,
  stringHydrostaticPsi,
  takeTop,
  volumeBbl,
  type Geometry,
} from '../../src/sim/column';
import {
  annulusCapacityBblPerFt,
  chokeGpm,
  chokePsi,
  hydrostaticPsi,
  pipeCapacityBblPerFt,
} from '../../src/sim/well';

// Plan v2's worked example: 8,000 ft of 8.75 in hole with 5 in pipe.
const GEO: Geometry = {
  depthFt: 8000,
  stringBblPerFt: pipeCapacityBblPerFt(4.276),
  annulusBblPerFt: annulusCapacityBblPerFt(8.75, 5),
};

describe('a hole full of mud', () => {
  it('holds plan v2 volumes: 142 bbl in the string, 401 in the annulus', () => {
    const col = createColumn(GEO, 10.5);
    expect(volumeBbl(col.string)).toBeCloseTo(142.1, 0);
    expect(volumeBbl(col.annulus)).toBeCloseTo(401, 0);
    expect(stringCapacityBbl(GEO)).toBeCloseTo(volumeBbl(col.string), 9);
  });

  it('weighs 0.052 x MW x TVD on both sides of the U-tube', () => {
    const col = createColumn(GEO, 10.5);
    const layout = annulusLayout(col, GEO);
    expect(annulusPsiAt(layout, 8000, 0, 0, 8000)).toBeCloseTo(hydrostaticPsi(10.5, 8000), 6);
    expect(stringHydrostaticPsi(col, GEO)).toBeCloseTo(hydrostaticPsi(10.5, 8000), 6);
    // Half way down, half the weight; friction adds its share by depth.
    expect(annulusPsiAt(layout, 4000, 100, 60, 8000)).toBeCloseTo(100 + hydrostaticPsi(10.5, 4000) + 30, 6);
  });
});

describe('pumping', () => {
  it('moves kill mud down the string and up the annulus, keeping every bbl', () => {
    const col = createColumn(GEO, 10.5);
    const before = volumeBbl(col.string) + volumeBbl(col.annulus);
    // 1,421 strokes at 0.1 bbl fills the string with kill mud: none out of the bit yet.
    for (let i = 0; i < 1421; i++) pump(col, 0.1, 11.3);
    const out = overflowTop(col, GEO);
    expect(volumeBbl(out)).toBeCloseTo(142.1, 0);
    expect(volumeBbl(col.string) + volumeBbl(col.annulus)).toBeCloseTo(before, 6);
    expect(col.string.every((s) => Math.abs(s.ppg - 11.3) < 0.03)).toBe(true);
    expect(stringHydrostaticPsi(col, GEO)).toBeGreaterThan(hydrostaticPsi(11.2, 8000));
    // The annulus still holds the old mud.
    expect(annulusPsiAt(annulusLayout(col, GEO), 8000, 0, 0, 8000)).toBeCloseTo(hydrostaticPsi(10.5, 8000), 2);
  });

  it('brings kill mud to the surface after the string and annulus volumes are pumped', () => {
    const col = createColumn(GEO, 10.5);
    let pumped = 0;
    while (pumped < 142.1 + 401.3 + 1) {
      pump(col, 1, 11.3);
      overflowTop(col, GEO);
      pumped += 1;
    }
    expect(annulusPsiAt(annulusLayout(col, GEO), 8000, 0, 0, 8000)).toBeCloseTo(hydrostaticPsi(11.3, 8000), 0);
  });
});

describe('gas', () => {
  it('grows as it rises: pressure x volume stays the same (Boyle)', () => {
    const col = createColumn(GEO, 10.5);
    const bhp = hydrostaticPsi(10.5, 8000);
    addAtBottom(col, influx('gas', 10, bhp));
    overflowTop(col, GEO);
    expandGas(col, GEO, 0, 0);
    const deep = gasBbl(col);
    expect(deep).toBeGreaterThan(9.5);
    expect(deep).toBeLessThan(10.5);
    // Circulate it most of the way up: much bigger near the surface.
    for (let i = 0; i < 300; i++) {
      pump(col, 1, 10.5);
      expandGas(col, GEO, 0, 0);
      overflowTop(col, GEO);
    }
    expect(gasBbl(col)).toBeGreaterThan(deep * 2.5);
    for (const s of col.annulus.filter((x) => x.fluid === 'gas')) expect(s.pv).toBeGreaterThan(0);
  });

  it('migrates up through still mud, swapping places with the mud above', () => {
    const col = createColumn(GEO, 10.5);
    addAtBottom(col, influx('gas', 5, hydrostaticPsi(10.5, 8000)));
    overflowTop(col, GEO);
    const depthOfGas = (): number => {
      const p = annulusLayout(col, GEO).find((x) => x.slug.fluid === 'gas');
      return p ? p.baseFt : -1;
    };
    expect(depthOfGas()).toBeCloseTo(8000, 6);
    const liquid = liquidBbl(col);
    migrate(col, GEO, 1000);
    expect(depthOfGas()).toBeCloseTo(7000, 3);
    expect(liquidBbl(col)).toBeCloseTo(liquid, 9);
  });
});

describe('losses and a falling level', () => {
  it('drops the fluid level when mud goes into the rock with the pumps off', () => {
    const col = createColumn(GEO, 10.5);
    const lost = loseAt(col, GEO, 5000, 20.06);
    expect(lost).toBeCloseTo(20.06, 9);
    expect(fluidLevelFt(col, GEO)).toBeCloseTo(20.06 / GEO.annulusBblPerFt, 3);
    // Lower level, lower bottomhole pressure: the loss-then-kick start.
    const bhp = annulusPsiAt(annulusLayout(col, GEO), 8000, 0, 0, 8000);
    expect(bhp).toBeLessThan(hydrostaticPsi(10.5, 8000) - 200);
  });
});

describe('deepening the hole', () => {
  it('adds a joint of pipe and new hole, both full', () => {
    const col = createColumn(GEO, 10.5);
    const deeper = { ...GEO, depthFt: 8031 };
    const added = deepen(col, deeper, 31, 10.5);
    expect(added).toBeCloseTo(31 * (GEO.stringBblPerFt + GEO.annulusBblPerFt), 9);
    expect(volumeBbl(col.annulus)).toBeCloseTo(annulusCapacityBbl(deeper), 9);
    expect(volumeBbl(col.string)).toBeCloseTo(stringCapacityBbl(deeper), 9);
  });
});

describe('the closed well', () => {
  const shut = (): number => 0;

  it('holds no pressure when nothing has come in', () => {
    const col = createColumn(GEO, 10.5);
    expect(solveClosedWell(col, GEO, 0, shut).surfacePsi).toBe(0);
  });

  it('squeezes up by K psi for each bbl of liquid forced in', () => {
    const col = createColumn(GEO, 10.5);
    const k = stiffnessPsiPerBbl(col);
    addAtBottom(col, mud(10.5, 1));
    const r = solveClosedWell(col, GEO, 0, shut);
    expect(r.surfacePsi).toBeCloseTo(k, -1);
    expect(r.outBbl).toBe(0);
  });

  it('is softer with gas in it (gas squeezes much more than mud)', () => {
    const liquidOnly = createColumn(GEO, 10.5);
    addAtBottom(liquidOnly, mud(10.5, 1));
    const withGas = createColumn(GEO, 10.5);
    addAtBottom(withGas, influx('gas', 10, hydrostaticPsi(10.5, 8000)));
    overflowTop(withGas, GEO);
    expandGas(withGas, GEO, 0, 0);
    overflowTop(withGas, GEO);
    expect(solveClosedWell(withGas, GEO, 0, shut).surfacePsi).toBeLessThan(1);
    addAtBottom(withGas, mud(10.5, 1));
    // About 0.71 of the liquid-only rise with these volumes.
    expect(solveClosedWell(withGas, GEO, 0, shut).surfacePsi).toBeLessThan(
      0.8 * solveClosedWell(liquidOnly, GEO, 0, shut).surfacePsi,
    );
  });

  it('lets the choke pass what comes in, at the choke formula pressure', () => {
    const col = createColumn(GEO, 10.5);
    // One step of the kill rate, 3 bbl/min for a second, with the choke 30% open.
    const gpm = 126;
    const opening = 0.3;
    let psi = 0;
    for (let i = 0; i < 1200; i++) {
      pump(col, gpm / 42 / 60, 10.5);
      const r = solveClosedWell(col, GEO, 0, (p, ppg) => chokeGpm(p, ppg, opening) / 42 / 60);
      takeTop(col, r.outBbl);
      psi = r.surfacePsi;
    }
    expect(psi).toBeCloseTo(chokePsi(10.5, gpm, opening), -1);
  });
});

describe('the choke', () => {
  it('is the nozzle formula and its inverse', () => {
    const psi = chokePsi(10.5, 126, 0.3);
    expect(psi).toBeGreaterThan(100);
    expect(chokeGpm(psi, 10.5, 0.3)).toBeCloseTo(126, 6);
    expect(chokePsi(10.5, 126, 0)).toBe(Infinity);
    expect(chokeGpm(500, 10.5, 0)).toBe(0);
  });

  it('passes gas far faster than mud at the same pressure', () => {
    expect(chokeGpm(300, 1.9, 0.3)).toBeGreaterThan(2 * chokeGpm(300, 10.5, 0.3));
  });
});

describe('tidying', () => {
  it('blends mud slugs closer than the merge step and drops empty ones', () => {
    const slugs = [mud(10.5, 10), mud(10.51, 10), mud(11.3, 0), mud(11.3, 5)];
    normalize(slugs);
    expect(slugs).toHaveLength(2);
    expect(slugs[0]?.ppg).toBeCloseTo(10.505, 9);
    expect(slugs[1]?.ppg).toBe(11.3);
  });
});
