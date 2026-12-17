import { describe, expect, it } from 'vitest';
import {
  annularLossPsi,
  annulusCapacityBblPerFt,
  bitLossPsi,
  differentialStickingRisk,
  fcpPsi,
  icpPsi,
  maaspPsi,
  mixedKillMudPpg,
  pipeCapacityBblPerFt,
  standpipePsi,
  stringLossPsi,
  strokesFor,
  ecdPpg,
  hydrostaticPsi,
  influxBblPerMin,
  killMudPpg,
  lossBblPerMin,
  psiToPpg,
  readOpenHole,
  type Layer,
} from '../../src/sim/well';

describe('hydrostatic pressure', () => {
  it('is 0.052 x MW x TVD', () => {
    expect(hydrostaticPsi(11.3, 4500)).toBeCloseTo(2644.2, 6);
    expect(hydrostaticPsi(8.33, 1000)).toBeCloseTo(433.16, 6); // fresh water
  });

  it('turns back into the same ppg', () => {
    expect(psiToPpg(hydrostaticPsi(12.4, 7300), 7300)).toBeCloseTo(12.4, 10);
  });
});

describe('ECD', () => {
  // The plan's check: Kick showed 11.49 to 11.62 ECD with 11.3 ppg mud.
  it("reproduces Kick: 11.3 ppg at 850 gpm and 4,500 ft gives about 11.5", () => {
    const ecd = ecdPpg(11.3, 850, 4500, 4500);
    expect(ecd).toBeGreaterThanOrEqual(11.49);
    expect(ecd).toBeLessThanOrEqual(11.62);
    // Worked by hand: APL = 1.6 x 11.3 x 0.85^1.8 x 4.5 = 60.74 psi; 60.74 / 234 = 0.2596.
    expect(annularLossPsi(11.3, 850, 4500)).toBeCloseTo(60.74, 1);
    expect(ecd).toBeCloseTo(11.56, 2);
  });

  it("reproduces Kick: 11.6 ppg mud reads 11.88 to 11.92", () => {
    const ecd = ecdPpg(11.6, 900, 4500, 4500);
    expect(ecd).toBeGreaterThanOrEqual(11.88);
    expect(ecd).toBeLessThanOrEqual(11.92);
  });

  it('falls back to the mud weight with the pumps off', () => {
    expect(ecdPpg(11.3, 0, 4500, 4500)).toBe(11.3);
    expect(annularLossPsi(11.3, 0, 4500)).toBe(0);
  });

  it('rises with pump rate', () => {
    const slow = ecdPpg(11.3, 600, 4500, 4500);
    const fast = ecdPpg(11.3, 1100, 4500, 4500);
    expect(fast).toBeGreaterThan(slow);
  });

  it('is safe at the surface', () => {
    expect(ecdPpg(11.3, 850, 0, 0)).toBe(11.3);
  });
});

describe('kicks and losses', () => {
  it('influx follows c x underbalance x open ft / 1000', () => {
    expect(influxBblPerMin(0.004, 200, 50)).toBeCloseTo(0.04, 10);
    expect(influxBblPerMin(0.0005, 200, 50)).toBeCloseTo(0.005, 10);
  });

  it('has no influx when overbalanced', () => {
    expect(influxBblPerMin(0.004, -50, 100)).toBe(0);
    expect(influxBblPerMin(0.004, 0, 100)).toBe(0);
  });

  it('loses mud only over the fracture pressure: c x psi over x weak ft / 1000', () => {
    expect(lossBblPerMin(0.01, -10, 100)).toBe(0);
    expect(lossBblPerMin(0.01, 100, 50)).toBeCloseTo(0.05, 10);
    // The weak zone counts at most 100 ft, however much rock is open.
    expect(lossBblPerMin(0.01, 100, 1000)).toBeCloseTo(0.1, 10);
  });

  it('kill mud weight is MW + SIDPP / (0.052 x TVD)', () => {
    expect(killMudPpg(11.3, 300, 4500)).toBeCloseTo(11.3 + 300 / 234, 10);
    expect(killMudPpg(11.3, -20, 4500)).toBe(11.3);
  });
});

describe('reading the open hole', () => {
  // A small test well: surface casing to 1,000 ft, then shale, a sand and a
  // slightly overpressured dolomite.
  const layers: Layer[] = [
    { topFt: 0, baseFt: 1000, porePpg: 8.6, fracPpg: 13.0, permeable: true, cPerm: 0.002, cLoss: 0.004 },
    { topFt: 1000, baseFt: 3000, porePpg: 9.0, fracPpg: 14.0, permeable: false, cPerm: 0, cLoss: 0.002 },
    { topFt: 3000, baseFt: 3200, porePpg: 11.0, fracPpg: 13.5, permeable: true, cPerm: 0.001, cLoss: 0.004 },
    { topFt: 3200, baseFt: 6000, porePpg: 11.6, fracPpg: 12.5, permeable: true, cPerm: 0.004, cLoss: 0.002 },
  ];

  it('skips rock behind casing and below the bit', () => {
    const r = readOpenHole(layers, 1000, 3100, 11.3);
    expect(r.layers.map((l) => l.layer.topFt)).toEqual([1000, 3000]);
    expect(r.layers[1]?.openFt).toBe(100);
  });

  it('kicks on a connection but not while pumping heavier mud', () => {
    // Pumps off: 11.3 ppg against 11.6 pore in 1,300 ft of open dolomite.
    const off = readOpenHole(layers, 1000, 4500, 11.3);
    // (11.6 - 11.3) x 0.052 x 4,500 = 70.2 psi under; 0.004 x 70.2 x 1,300 / 1,000.
    expect(off.influxBblPerMin).toBeCloseTo(0.36504, 5);
    expect(off.poreMarginPpg).toBeCloseTo(-0.3, 10);

    const pumping = readOpenHole(layers, 1000, 4500, ecdPpg(11.6, 900, 4500, 4500));
    expect(pumping.influxBblPerMin).toBe(0);
    expect(pumping.lossBblPerMin).toBe(0);
  });

  it('loses mud at the weakest layer when the pressure is too high', () => {
    const r = readOpenHole(layers, 1000, 4500, 12.7);
    // (12.7 - 12.5) x 0.052 x 4,500 = 46.8 psi over at the base;
    // 0.002 x 46.8 x 100 weak ft / 1000.
    expect(r.lossBblPerMin).toBeCloseTo(0.00936, 6);
    expect(r.fracMarginPpg).toBeCloseTo(-0.2, 10);
  });

  it('flags differential sticking only when still, overbalanced and permeable', () => {
    const depleted: Layer[] = [
      { topFt: 2000, baseFt: 5000, porePpg: 5.0, fracPpg: 14, permeable: true, cPerm: 0.001, cLoss: 0.004 },
    ];
    // (12 - 5) x 0.052 x 5,000 = 1,820 psi overbalance.
    const r = readOpenHole(depleted, 2000, 5000, 12);
    expect(differentialStickingRisk(r, 3)).toBe(true);
    expect(differentialStickingRisk(r, 1)).toBe(false);

    const tight = readOpenHole([{ ...depleted[0]!, permeable: false, cPerm: 0 }], 2000, 5000, 12);
    expect(differentialStickingRisk(tight, 3)).toBe(false);
  });

  it('reads a pressure that changes with depth: surface pressure counts most at the shoe', () => {
    // 11.3 ppg mud with 400 psi held at the surface.
    const psiAt = (ft: number): number => 400 + hydrostaticPsi(11.3, ft);
    const r = readOpenHole(layers, 1000, 4500, psiAt);
    // At the 1,000 ft shoe that is 11.3 + 400 / 52 = 19 ppg: well over 14.
    const shale = r.layers[0]!;
    expect(shale.lossDepthFt).toBe(1000);
    expect(shale.overFracPsi).toBeCloseTo(400 + hydrostaticPsi(11.3 - 14, 1000), 6);
    expect(r.lossBblPerMin).toBeGreaterThan(0);
    // And it holds the dolomite: no influx.
    expect(r.influxBblPerMin).toBe(0);
  });
});

describe('standpipe pressure (plan v2)', () => {
  it("is string loss + bit loss + annular loss: 2,705 psi at 11.3 ppg, 850 gpm, 4,500 ft", () => {
    expect(stringLossPsi(11.3, 850, 4500)).toBeCloseTo(759.1, 0);
    expect(bitLossPsi(11.3, 850)).toBeCloseTo(1885.0, 0);
    expect(annularLossPsi(11.3, 850, 4500)).toBeCloseTo(60.7, 0);
    const spp = standpipePsi(11.3, 850, 4500);
    expect(Math.round(spp)).toBe(2705);
    // Inside the range Kick showed while drilling.
    expect(spp).toBeGreaterThan(2188);
    expect(spp).toBeLessThan(3211);
  });

  it('is zero with the pumps off', () => {
    expect(standpipePsi(11.3, 0, 4500)).toBe(0);
  });

  it('rises with mud weight and pump rate', () => {
    expect(standpipePsi(12, 850, 4500)).toBeGreaterThan(standpipePsi(11.3, 850, 4500));
    expect(standpipePsi(11.3, 900, 4500)).toBeGreaterThan(standpipePsi(11.3, 850, 4500));
  });
});

describe('pipe and hole volumes', () => {
  it('match the plan v2 worked example at 8,000 ft', () => {
    // 5 in drill pipe, 4.276 in inside: 142 bbl, or 1,421 strokes at 0.1 bbl a stroke.
    const stringBbl = pipeCapacityBblPerFt(4.276) * 8000;
    expect(stringBbl).toBeCloseTo(142.1, 1);
    expect(Math.round(strokesFor(stringBbl))).toBe(1421);
    // 8.75 in hole around 5 in pipe: 401 bbl.
    const annulusBbl = annulusCapacityBblPerFt(8.75, 5) * 8000;
    expect(Math.round(annulusBbl)).toBe(401);
    // A full circulation at 3 bbl a minute: 181 game minutes.
    expect(Math.round((stringBbl + annulusBbl) / 3)).toBe(181);
  });
});

describe('the kill sheet (plan v2 worked example)', () => {
  // 8,000 ft TVD, 10.5 ppg mud, SIDPP 300 psi, slow rate pressure 600 psi.
  it('gives kill mud 11.22 ppg, mixed as 11.3', () => {
    const kmw = killMudPpg(10.5, 300, 8000);
    expect(kmw).toBeCloseTo(11.22, 2);
    expect(mixedKillMudPpg(kmw)).toBeCloseTo(11.3, 9);
    expect(mixedKillMudPpg(11.3)).toBeCloseTo(11.3, 9); // already a mixable step
  });

  it('gives ICP 900 psi and FCP 646 psi', () => {
    expect(icpPsi(300, 600)).toBe(900);
    expect(Math.round(fcpPsi(600, 11.3, 10.5))).toBe(646);
  });

  it('gives MAASP 546 psi for a 13.5 ppg leak-off at a 3,500 ft shoe with 10.5 ppg mud', () => {
    expect(Math.round(maaspPsi(13.5, 10.5, 3500))).toBe(546);
    expect(maaspPsi(10, 10.5, 3500)).toBe(0); // mud already past the leak-off
  });
});
