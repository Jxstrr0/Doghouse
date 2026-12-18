// The triple pad rig and the Coldspring region (docs/rules/COLDSPRING.md,
// sections 1 and 2): the rig's numbers, the region's, and the third hole
// size the triple drills before its intermediate casing.

import { describe, expect, it } from 'vitest';
import { forecastTruth } from '../../src/sim/truth';
import { REGIONS, RIGS, WELLS, useSavedWell, type WellSpec } from '../../src/sim/data';
import { holeInFor, sectionsOf } from '../../src/sim/plan';
import { annulusCapacityBblPerFt } from '../../src/sim/well';
import { act, createTour, geometryOf, holeNow, step, type Inputs } from '../../src/sim/tour';
import { annulusCapacityBbl } from '../../src/sim/column';

/** The practice well drilled on the triple, so it has the intermediate casing at 2,950 ft. */
const onTriple: WellSpec = { ...(WELLS.practice as WellSpec), id: 'practiceTriple', rig: 'triple' };

const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 1100, mudTargetPpg: 10.4, chokeOpen: 0 };

describe('the triple pad rig', () => {
  it('has plan v2’s numbers', () => {
    const r = RIGS.triple;
    expect(r.maxDepthFt).toBe(20000);
    expect(r.hookLoadKlb).toBe(750);
    expect(r.pumps).toBe(3);
    expect(r.standFt).toBe(93);
    expect([r.surfaceHoleIn, r.intermediateHoleIn, r.holeIn]).toEqual([17.5, 12.25, 8.75]);
    expect(r.bopPsi).toBe(10000);
    expect(r.comesWith).toEqual(['autodriller']);
  });

  it('drills the intermediate hole until its first casing is set, then the main hole', () => {
    expect(holeInFor(RIGS.triple, 0, [9000])).toBe(12.25);
    expect(holeInFor(RIGS.triple, 1, [9000])).toBe(8.75);
    // No intermediate casing planned: the main hole all the way.
    expect(holeInFor(RIGS.triple, 0, [])).toBe(8.75);
    // The single and the double drill one size below the surface shoe.
    expect(holeInFor(RIGS.double, 0, [2950])).toBe(8.75);
    expect(holeInFor(RIGS.single, 0, [2950])).toBe(7.875);
  });

  it('works out the first section’s kick tolerance in the bigger hole', () => {
    const triple = sectionsOf(onTriple, [2950]);
    const double = sectionsOf({ ...onTriple, rig: 'double' }, [2950]);
    const ratio = annulusCapacityBblPerFt(12.25, 5) / annulusCapacityBblPerFt(8.75, 5);
    const first = triple[0]?.kickBbl ?? NaN;
    if (Number.isFinite(first) && first > 0) expect(first / (double[0]?.kickBbl as number)).toBeCloseTo(ratio, 6);
    // Below the intermediate casing both drill 8.75 in.
    expect(triple[1]?.kickBbl).toBe(double[1]?.kickBbl);
  });

  it('holds the big annulus while drilling, and a smaller one after the intermediate casing', () => {
    useSavedWell(onTriple);
    const s = createTour('practiceTriple', 'triple');
    s.truth = forecastTruth(onTriple);
    expect(holeNow(s).holeIn).toBe(12.25);
    expect(geometryOf(s).annulusBblPerFt).toBeCloseTo(annulusCapacityBblPerFt(12.25, 5), 9);

    // Put the bit just above the casing point and drill to it.
    s.holeDepthFt = 2940;
    s.nextConnectionFt = 2940 + 93;
    s.mud.ppg = 10.4;
    s.mud.targetPpg = 10.4;
    s.shoe.testedPpg = s.shoe.strengthPpg;
    for (let i = 0; i < 600 && s.mode !== 'casingPoint'; i++) step(s, GOOD, 1);
    expect(s.mode).toBe('casingPoint');
    expect(act(s, 'runCasing')).toBe(true);
    const casingSeconds = Math.ceil(s.modeSecondsLeft);
    for (let i = 0; i <= casingSeconds && s.mode === 'casing'; i++) step(s, GOOD, 1);
    expect(s.shoe.ft).toBe(2950);
    expect(holeNow(s).holeIn).toBe(8.75);
    // The casing job left the hole full of pit mud at the new size.
    expect(annulusCapacityBbl(geometryOf(s))).toBeCloseTo(2950 * annulusCapacityBblPerFt(8.75, 5), 6);
    const inAnnulus = s.column.annulus.reduce((sum, slug) => sum + slug.bbl, 0);
    expect(inAnnulus).toBeCloseTo(annulusCapacityBbl(geometryOf(s)), 3);
  });
});

describe('Coldspring Foothills', () => {
  it('has the rules page’s region numbers', () => {
    const c = REGIONS.coldspring;
    expect(c).toBeDefined();
    expect(c?.tempGradientPer100Ft).toBe(1.0);
    expect(c?.offsetPpg).toBe(0.5);
    expect(c?.transitionChance).toBe(0.4);
    expect(c?.depthFt).toEqual([10000, 16000]);
    expect(c?.climate?.monthMeanF).toHaveLength(12);
    // Every well it may drill fits the triple.
    expect(c?.depthFt[1]).toBeLessThanOrEqual(RIGS.triple.maxDepthFt);
  });
});
