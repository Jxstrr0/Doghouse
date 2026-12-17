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

describe('the well checker', () => {
  it('passes every hand-made well', () => {
    for (const w of Object.values(WELLS)) expect(checkWell(w)).toEqual([]);
  });

  it('passes all eight Esker templates over 50 seeds each', () => {
    expect(esker).toHaveLength(8);
    for (const t of esker) expect(checkTemplate(t)).toEqual([]);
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
    for (const t of esker) expect(hasString(`operator.${t.operator}`), t.operator).toBe(true);
    expect(hasString('rig.single') && hasString('rig.double')).toBe(true);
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
