// The well checker over every well and template (plan v2, Well content
// pipeline): hand-made wells, each template, and the wells 50 seeds make
// from each. `npm run wells` runs just this file.

import { describe, expect, it } from 'vitest';
import { RIGS, WELLS, type WellSpec } from '../../src/sim/data';
import { generateWell, TEMPLATES, templateById } from '../../src/sim/templates';
import { checkTemplate, checkWell } from '../../src/sim/wellcheck';
import { hasString } from '../../src/data/strings';
import { createTour, step } from '../../src/sim/tour';
import { useSavedWell, forgetSavedWells } from '../../src/sim/data';

const esker = TEMPLATES.esker ?? [];
const coldspring = TEMPLATES.coldspring ?? [];
const fireweed = TEMPLATES.fireweed ?? [];
const greyBanks = TEMPLATES.greyBanks ?? [];

describe('the well checker', () => {
  it('passes every hand-made well', () => {
    for (const w of Object.values(WELLS)) expect(checkWell(w)).toEqual([]);
  });

  it('passes all eight Esker templates over 50 seeds each', () => {
    expect(esker).toHaveLength(8);
    for (const t of esker) expect(checkTemplate(t)).toEqual([]);
  });

  it('passes all eight Coldspring templates over 50 seeds each', () => {
    expect(coldspring).toHaveLength(8);
    for (const t of coldspring) expect(checkTemplate(t)).toEqual([]);
  });

  it('passes all eight Fireweed templates over 50 seeds each', () => {
    expect(fireweed).toHaveLength(8);
    for (const t of fireweed) expect(checkTemplate(t)).toEqual([]);
  });

  it('passes the Grey Banks jackup templates over 50 seeds each', () => {
    expect(greyBanks.length).toBeGreaterThanOrEqual(5);
    for (const t of greyBanks) expect(checkTemplate(t)).toEqual([]);
  });

  it('catches an offshore well with no water, water too deep for its rig, or a shoe too near the seabed', () => {
    const w = generateWell(templateById('greybanks-01')!, 'sea');
    expect(checkWell(w)).toEqual([]);
    const { waterDepthFt: _w, ...dry } = w;
    expect(checkWell(dry).some((p) => p.includes('needs a water depth'))).toBe(true);
    expect(checkWell({ ...w, waterDepthFt: 900 }).some((p) => p.includes("outside the jackup's"))).toBe(true);
    expect(checkWell({ ...w, waterDepthFt: 380, shoeFt: 900, startDepthFt: 900 }).some((p) => p.includes('under the seabed'))).toBe(true);
    expect(checkWell({ ...w, rig: 'triple' }).some((p) => p.includes('land rig'))).toBe(true);
  });

  it('catches a horizontal well that misses its target, or a target on a vertical well', () => {
    const w = generateWell(templateById('fireweed-02')!, 'miss');
    const off = { ...w, path: { ...w.path!, kopFt: w.path!.kopFt - 300 } };
    expect(checkWell(off).some((p) => p.includes('misses the target'))).toBe(true);
    const vertical = { ...(WELLS.practice as WellSpec) };
    vertical.layers = vertical.layers.map((l, i) => (i === 1 ? { ...l, target: true } : l));
    expect(checkWell(vertical).some((p) => p.includes('needs a well path'))).toBe(true);
  });

  it('catches a Coldspring casing shoe too weak for the worst seed below it', () => {
    const w = generateWell(templateById('coldspring-03')!, 'weak');
    // The intermediate casing sits in the anhydrite; make that rock ordinary shale-strong.
    const i = w.layers.findIndex((l) => l.topFt <= w.casingPoints[0]! && l.baseFt > w.casingPoints[0]!);
    const layers = w.layers.map((l, k) => (k === i ? { ...l, fracPpg: 14.4 } : l));
    expect(checkWell(w)).toEqual([]);
    expect(checkWell({ ...w, layers }).some((p) => p.includes('needs a shoe of'))).toBe(true);
  });

  it('catches a sour layer that cannot flow gas, and a hardness out of range', () => {
    const w = generateWell(templateById('coldspring-02')!, 'sour');
    const layers = w.layers.map((l, k) => (k === 0 ? { ...l, sour: 1 } : k === 1 ? { ...l, hard: 3 } : l));
    const problems = checkWell({ ...w, layers });
    expect(problems.some((p) => p.includes('only a permeable gas layer can be sour'))).toBe(true);
    expect(problems.some((p) => p.includes('hard 3 out of range'))).toBe(true);
  });

  it('catches a closed mud window, a gap between layers and a shoe in sand', () => {
    const base = WELLS.practice as WellSpec;
    const layers = base.layers.map((l) => ({ ...l }));
    layers[2] = { ...layers[2]!, fracPpg: layers[2]!.porePpg + 0.3 };
    layers[4] = { ...layers[4]!, topFt: layers[4]!.topFt + 10 };
    const problems = checkWell({ ...base, layers, shoeFt: 1250, startDepthFt: 1250 });
    expect(problems.some((p) => p.includes('pore-to-frac margin'))).toBe(true);
    expect(problems.some((p) => p.includes("doesn't start where"))).toBe(true);
    expect(problems.some((p) => p.includes('permeable rock'))).toBe(true);
  });

  it('catches a well too deep for its rig and a made-up operator', () => {
    const base = WELLS.practice as WellSpec;
    const problems = checkWell({ ...base, tdFt: RIGS.single.maxDepthFt + 500, operator: 'acme' as never });
    expect(problems.some((p) => p.includes('past the single'))).toBe(true);
    expect(problems.some((p) => p.includes('NAMES'))).toBe(true);
  });
});

describe('generated wells', () => {
  it('are the same for the same seed and differ between seeds', () => {
    const t = templateById('esker-04')!;
    expect(generateWell(t, 'a')).toEqual(generateWell(t, 'a'));
    const a = generateWell(t, 'a');
    const b = generateWell(t, 'b');
    expect(a.id).toBe('esker-04~a');
    expect(a.template).toBe('esker-04');
    expect(a.layers.map((l) => l.topFt)).not.toEqual(b.layers.map((l) => l.topFt));
  });

  it('are drawn exactly as before Coldspring added sour and hard rock', () => {
    // Taken from main before the Coldspring templates: the new draws come
    // after everything else, so Esker seeds still make the same wells.
    const two = generateWell(templateById('esker-02')!, 'same');
    expect([two.tdFt, two.lease, two.layers.map((l) => `${l.topFt}:${l.porePpg}`).join(' ')]).toEqual([
      3680,
      '15-19',
      '0:8.74 950:8.96 1050:9 2190:9.1 2280:9.34 3000:10.19 3130:9.73 3390:10.07 3560:9.82',
    ]);
    const seven = generateWell(templateById('esker-07')!, 'same');
    expect([seven.casingPoints, seven.start]).toEqual([[3080, 5390], { month: 2, day: 24, minute: 360 }]);
    expect(seven.layers.some((l) => l.sour !== undefined || l.hard !== undefined)).toBe(false);
  });

  it('draw sour and hard rock inside the template ranges', () => {
    const t = templateById('coldspring-02')!;
    const i = t.layers.findIndex((l) => l.sour !== undefined);
    const [sLo, sHi] = t.layers[i]!.sour as [number, number];
    const [hLo, hHi] = t.layers[i]!.hard as [number, number];
    const seen = new Set<number>();
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const layer = generateWell(t, seed).layers[i]!;
      expect(layer.sour!).toBeGreaterThanOrEqual(sLo);
      expect(layer.sour!).toBeLessThanOrEqual(sHi);
      expect(layer.hard!).toBeGreaterThanOrEqual(hLo);
      expect(layer.hard!).toBeLessThanOrEqual(hHi);
      seen.add(layer.sour!);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('land a horizontal well on its target: KOP from the zone centre, TD at the end of the lateral', () => {
    const t = templateById('fireweed-06')!;
    for (const seed of ['p', 'q', 'r']) {
      const w = generateWell(t, seed);
      const zone = w.layers.find((l) => l.target)!;
      expect(w.path!.burPer100Ft).toBe(8);
      expect(w.path!.lateralFt).toBeGreaterThanOrEqual(t.path!.lateralFt[0]);
      expect(w.path!.lateralFt).toBeLessThanOrEqual(t.path!.lateralFt[1]);
      // R = 5,729.6 / 8 = 716 ft: the curve lands at KOP + R, the zone's centre.
      expect(w.path!.kopFt + 716.2).toBeCloseTo((zone.topFt + zone.baseFt) / 2, -1);
      expect(Math.abs(w.tdFt - (w.path!.kopFt + 1125 + w.path!.lateralFt))).toBeLessThanOrEqual(10);
      expect(Math.max(...w.casingPoints)).toBeLessThan(w.path!.kopFt);
    }
  });

  it('keep each casing point just above the layer it guards', () => {
    const t = templateById('esker-07')!;
    for (const seed of ['x', 'y', 'z']) {
      const w = generateWell(t, seed);
      expect(w.casingPoints).toHaveLength(2);
      t.casingAboveLayer.forEach((i, k) => expect(w.layers[i]!.topFt - w.casingPoints[k]!).toBe(50));
    }
  });

  it('play: a tour starts on one and drills ahead', () => {
    const w = generateWell(templateById('esker-01')!, 'play');
    useSavedWell(w);
    const tour = createTour(w.id, 'play');
    for (let i = 0; i < 1200; i++) step(tour, { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: w.startMudPpg, chokeOpen: 0 }, 1);
    expect(tour.holeDepthFt).toBeGreaterThan(w.startDepthFt);
    forgetSavedWells();
  });

  it('name an operator with a line in the string table', () => {
    for (const t of [...esker, ...coldspring, ...fireweed]) expect(hasString(`operator.${t.operator}`), t.operator).toBe(true);
    expect(hasString('rig.single') && hasString('rig.double') && hasString('rig.triple')).toBe(true);
  });
});

describe('well names', () => {
  it('reads a career well as its operator and lease, a hand-made one by its own name', async () => {
    const { wellName } = await import('../../src/game/wellname');
    const w = generateWell(templateById('esker-02')!, 'name');
    expect(wellName(w)).toMatch(/^Red Coulee Resources \d\d-\d\d$/);
    expect(wellName(WELLS.practice!)).toBe('Practice well');
  });
});
