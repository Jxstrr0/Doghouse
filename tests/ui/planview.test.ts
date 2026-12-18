// The plan screen's words and numbers: what the cards, sections and the
// "at par" table say for a plan, in either units.

import { describe, expect, it } from 'vitest';
import { WELLS } from '../../src/sim/data';
import { defaultChoices, makePlan, parProfit } from '../../src/sim/plan';
import { formatter } from '../../src/ui/format';
import { planView } from '../../src/ui/planview';

const practice = WELLS.practice!;
const first = WELLS.first!;

describe('the plan screen', () => {
  it('shows the default plan: casing, two sections, both bits and every contract', () => {
    const v = planView(practice, defaultChoices(practice), 'oilfield');
    expect(v.presets).toEqual({ default: true, noCasing: false });
    expect(v.marker.ft).toBe(2950);
    expect(v.marker.short).toBe('2,950 ft');
    expect(v.sections.map((s) => s.level)).toEqual(['warn', 'ok']);
    expect(v.bits.map((b) => [b.id, b.picked])).toEqual([
      ['pdc', true],
      ['tricone', false],
    ]);
    expect(v.contracts.map((c) => c.id)).toEqual(['daywork', 'footage', 'turnkey']);
    expect(v.rows).toHaveLength(5);
    const profit = parProfit(practice, makePlan(practice, defaultChoices(practice)));
    expect(v.rows[4]?.[1]).toBe(formatter('oilfield').money(profit));
    expect(v.profitLow).toBe(false);
  });

  it('shows a section that cannot take a kick in red, and the marker waiting to be placed', () => {
    const v = planView(practice, { ...defaultChoices(practice), casingPoints: [] }, 'oilfield');
    expect(v.presets).toEqual({ default: false, noCasing: true });
    expect(v.sections).toHaveLength(1);
    expect(v.sections[0]?.level).toBe('danger');
    expect(v.marker.ft).toBeNull();
    expect(v.marker.restFt).toBe(2950);
    expect(v.marker.short).toBe('Add casing');
  });

  it('says who pays for bits, mud and casing, and prices footage per metre in metric', () => {
    const day = planView(practice, defaultChoices(practice), 'oilfield');
    expect(day.rows[2]?.[1]).toMatch(/the operator pays$/);
    const foot = planView(practice, { ...defaultChoices(practice), contract: 'footage' }, 'metric');
    expect(foot.rows[2]?.[1]).toMatch(/Sundog pays$/);
    expect(foot.rows[3]?.[1]).toMatch(/\/m, /);
    expect(foot.marker.short).toBe('899 m');
  });

  it('offers the guided well on daywork only', () => {
    const v = planView(first, defaultChoices(first), 'oilfield');
    expect(v.contracts.map((c) => c.id)).toEqual(['daywork']);
  });
});

describe('the safety record line', () => {
  it('shows only on a career, counting days since the last lost-time incident', async () => {
    const { safetyLine } = await import('../../src/ui/planview');
    const { newCareer } = await import('../../src/game/career');
    expect(safetyLine(null)).toBeNull();
    const c = newCareer();
    expect(safetyLine(c)).toContain('no lost-time incidents');
    const hurt = { ...c, day: 12.6, safety: { nearMisses: 3, recordables: 1, lostTime: 1, lastLostTimeDay: 2 } };
    expect(safetyLine(hurt)).toContain('10 days since the last lost-time incident');
    expect(safetyLine(hurt)).toContain('Recordable injuries: 1. Near misses: 3.');
  });
});

describe('a horizontal well on the plan screen', () => {
  it('says how the hole runs and draws the chart by vertical depth, down past the target', async () => {
    const { generateWell, templateById } = await import('../../src/sim/templates');
    const { chartDepthFt, deepestTvd } = await import('../../src/sim/data');
    const well = generateWell(templateById('fireweed-04')!, 'chart');
    const v = planView(well, defaultChoices(well), 'oilfield');
    expect(v.facts).toContain('Horizontal well');
    expect(v.facts).toContain(`${well.path!.lateralFt.toLocaleString('en-CA')} ft lateral`);
    const target = well.layers.find((l) => l.target)!;
    expect(chartDepthFt(well)).toBeGreaterThanOrEqual(target.baseFt);
    expect(chartDepthFt(well)).toBeGreaterThanOrEqual(deepestTvd(well));
    // Far shallower than TD along the hole: the chart isn't stretched by the lateral.
    expect(chartDepthFt(well)).toBeLessThan(well.tdFt - 3000);
    // A vertical well's chart still runs to TD.
    expect(chartDepthFt(practice)).toBe(practice.tdFt);
  });

  it('offers water- or oil-based mud in Fireweed, and no mud choice on Esker Plains', async () => {
    const { generateWell, templateById } = await import('../../src/sim/templates');
    expect(planView(practice, defaultChoices(practice), 'oilfield').muds).toEqual([]);
    const well = generateWell(templateById('fireweed-04')!, 'mud');
    const water = planView(well, defaultChoices(well), 'oilfield');
    expect(water.muds.map((m) => [m.id, m.picked])).toEqual([
      ['water', true],
      ['oil', false],
    ]);
    const oil = planView(well, { ...defaultChoices(well), mud: 'oil' }, 'oilfield');
    expect(oil.muds.map((m) => m.picked)).toEqual([false, true]);
    // The card's figure is the mud bill at par: oil-based costs more.
    const dollars = (text: string): number => Number(text.replace(/[^0-9]/g, ''));
    expect(dollars(oil.muds[1]!.figure)).toBeGreaterThan(dollars(oil.muds[0]!.figure));
  });
});

describe('a jackup well on the plan screen', () => {
  it('says the water depth, the sea and its outlook, the crane limit and the wait to jack up', async () => {
    const { generateWell, templateById } = await import('../../src/sim/templates');
    const { useSavedWell, forgetSavedWells } = await import('../../src/sim/data');
    const { createTour } = await import('../../src/sim/tour');
    const { jackupMoveWait } = await import('../../src/game/career');
    const { seaLines } = await import('../../src/ui/planview');
    const well = generateWell(templateById('greybanks-01')!, 'plan-sea');
    useSavedWell(well);
    try {
      const tour = createTour(well.id, 'plan-sea');
      const lines = seaLines(tour, well, 'oilfield')!;
      expect(lines[0]).toContain(`Offshore in ${well.waterDepthFt!.toLocaleString('en-CA')} ft of water`);
      expect(lines[1]).toContain('The crane stops over 10 ft');
      const jack = jackupMoveWait('jackup', well.id);
      expect(lines[2]).toContain(jack.hours > 0 ? 'waiting on weather' : 'calm seas');
      // Metres in metric.
      expect(seaLines(tour, well, 'metric')![0]).toMatch(/ m of water/);
      // Nothing on land.
      expect(seaLines(createTour('practice', 'x'), practice, 'oilfield')).toBeNull();
    } finally {
      forgetSavedWells();
    }
  });
});
