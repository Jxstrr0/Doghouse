// The heavy desert rig and the high-temperature MWD (docs/rules/OSSARA.md,
// sections 2 and 4), and a well's own temperature gradient.

import { afterEach, describe, expect, it } from 'vitest';
import { buyKit, buyRig, newCareer, rigsFor } from '../../src/game/career';
import { forgetSavedWells, RIGS, tempGradientOf, useSavedWell } from '../../src/sim/data';
import { kitFits } from '../../src/sim/kit';
import { careerView } from '../../src/ui/careerview';
import { formatter } from '../../src/ui/format';
import { createTour, step, type Inputs } from '../../src/sim/tour';
import { SALT } from './helpers/salt';

afterEach(() => forgetSavedWells());

describe('the heavy desert rig', () => {
  it('is deeper, stronger and pricier than the triple, as the rules page lists it', () => {
    const heavy = RIGS.heavy;
    expect(heavy.maxDepthFt).toBe(25000);
    expect(heavy.hookLoadKlb).toBe(1000);
    expect(heavy.pumps).toBe(4);
    expect(heavy.gpm[1]).toBe(1600);
    expect(heavy.mudPpg).toEqual([9, 19]);
    expect(heavy.bopPsi).toBe(15000);
    expect(heavy.torqueLimitKftLb).toBe(50);
    expect(heavy.price).toBeGreaterThan(RIGS.triple.price);
    expect(heavy.comesWith).toEqual(['autodriller']);
  });

  it('is the Toolpush’s to buy, not the Senior driller’s', () => {
    expect(rigsFor('senior')).not.toContain('heavy');
    expect(rigsFor('toolpush')).toContain('heavy');
    const senior = { ...newCareer('heavy'), rank: 'senior' as const, money: 5e6 };
    expect(buyRig(senior, 'heavy')).toBe('rank');
    const toolpush = buyRig({ ...senior, rank: 'toolpush' }, 'heavy');
    expect(typeof toolpush).toBe('object');
    expect(typeof toolpush === 'object' && toolpush.rig).toBe('heavy');
  });
});

describe('the high-temperature MWD', () => {
  it('fits only the triple and the heavy rig, and the shop offers it only there', () => {
    expect(kitFits('hiTempMwd', 'single')).toBe(false);
    expect(kitFits('hiTempMwd', 'triple')).toBe(true);
    expect(kitFits('hiTempMwd', 'heavy')).toBe(true);
    expect(kitFits('pvt', 'single')).toBe(true);
    const rich = { ...newCareer('mwd'), money: 1e6 };
    expect(buyKit(rich, 'hiTempMwd', false)).toBe('rig');
    expect(careerView(rich, formatter('oilfield')).shop.items.map((i) => i.id)).not.toContain('hiTempMwd');
    const onTriple = { ...rich, rig: 'triple' as const };
    expect(careerView(onTriple, formatter('oilfield')).shop.items.map((i) => i.id)).toContain('hiTempMwd');
    expect(typeof buyKit(onTriple, 'hiTempMwd', false)).toBe('object');
  });

  it('keeps the tool alive past 300 °F, up to 350 °F', () => {
    useSavedWell(SALT);
    const go: Inputs = { wobKlb: 0, rpm: 60, gpm: 600, mudTargetPpg: 10, chokeOpen: 0 };
    const plain = createTour('salt-test', 'mwd-1');
    const upgraded = createTour('salt-test', 'mwd-1', undefined, [{ id: 'hiTempMwd', secondHand: false }]);
    plain.heat.bottomF = 320;
    upgraded.heat.bottomF = 320;
    step(plain, go, 1);
    step(upgraded, go, 1);
    expect(plain.heat.mwdDark).toBe(true);
    expect(upgraded.heat.mwdDark).toBe(false);
    upgraded.heat.bottomF = 360;
    step(upgraded, go, 1);
    expect(upgraded.heat.mwdDark).toBe(true);
  });
});

describe('a well’s own temperature gradient', () => {
  it('wins over its region’s, and the tour reads it', () => {
    expect(tempGradientOf(SALT)).toBe(1.1); // Fireweed's
    const hot = { ...SALT, tempGradientPer100Ft: 1.3 };
    expect(tempGradientOf(hot)).toBe(1.3);
    useSavedWell(hot);
    const t = createTour('salt-test', 'grad-1');
    expect(t.heat.bottomF).toBeCloseTo(50 + 1.3 * SALT.startDepthFt / 100, 6);
  });
});
