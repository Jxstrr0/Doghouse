// The screen's words: what cabView() hands the page, in both unit systems,
// through a whole tour. No unfilled {slot}, no NaN, no "undefined".

import { describe, expect, it } from 'vitest';
import { createColumn } from '../../src/sim/column';
import { act, createTour, geometryOf, step, type Inputs, type TourState } from '../../src/sim/tour';
import type { Units } from '../../src/ui/format';
import { GAUGES, cabView, type CabView } from '../../src/ui/view';

const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 11.5, chokeOpen: 0 };

/** Every string anywhere inside a view. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out);
  return out;
}

function checkWords(view: CabView, where: string): void {
  for (const text of strings(view)) {
    expect(text, where).not.toMatch(/\{\w+\}|NaN|undefined|Infinity/);
  }
}

function views(state: TourState, units: Units): CabView[] {
  return GAUGES.map((g) => cabView(state, units, GOOD, g));
}

describe('the cab view', () => {
  it('reads correctly at the start of the practice well', () => {
    const s = createTour('practice', 'view');
    expect(cabView(s, 'oilfield', GOOD, 'ecd').depth).toBe('450 ft');
    step(s, GOOD, 1);
    const v = cabView(s, 'oilfield', GOOD, 'ecd');
    expect(v.mode).toBe('Drilling');
    expect(v.clock).toBe('Nov 2 · 06:00');
    expect(v.radio?.speaker).toBe('Toolpush');
    expect(v.hole.shoe).toBe('Shoe 450 ft');
    expect(v.faders.pumps.readout).toContain('850');
    expect(Object.values(v.lamps).every((l) => l.level === 'off')).toBe(true);
  });

  it('switches every number to metric', () => {
    const s = createTour('practice', 'metric');
    const v = cabView(s, 'metric', GOOD, 'ecd');
    expect(v.depth).toBe('137 m');
    expect(v.hole.shoe).toBe('Shoe 137 m');
    expect(v.gauges.ecd.unit).toBe('kg/m³');
    expect(v.gauges.spp.unit).toBe('kPa');
  });

  it('never shows a broken line through a whole tour, in either units', { timeout: 30_000 }, () => {
    const s = createTour('practice', 'words');
    let seconds = 0;
    let shutInDone = false;
    let sawLeakOff = false;
    while (s.mode !== 'td' && seconds < 36 * 3600) {
      step(s, GOOD, 1);
      seconds++;
      if (seconds % 900 === 0) {
        for (const units of ['oilfield', 'metric'] as const) {
          for (const v of views(s, units)) checkWords(v, `${units} at ${seconds}s, ${s.mode}`);
        }
      }
      // At the casing point: check the words, run casing; and once more for the shoe test.
      if (s.mode === 'casingPoint' || (s.mode === 'leakOff' && !sawLeakOff)) {
        for (const units of ['oilfield', 'metric'] as const) {
          for (const v of views(s, units)) checkWords(v, `${units} ${s.mode}`);
        }
        if (s.mode === 'casingPoint') {
          expect(cabView(s, 'oilfield', GOOD, 'ecd').actions.casing).toEqual({ label: 'Run casing', enabled: true, hold: false });
          act(s, 'runCasing');
        } else sawLeakOff = true;
      }
      // Shut in once on the way down, to cover the shut-in helper lines.
      if (!shutInDone && s.holeDepthFt > 2000 && s.mode === 'drilling') {
        act(s, 'shutIn'); // the crew stops the pumps as it closes
        for (let i = 0; i < 300; i++) step(s, { ...GOOD, gpm: 0 }, 1);
        for (const v of views(s, 'oilfield')) checkWords(v, 'shut in');
        expect(cabView(s, 'oilfield', GOOD, 'ecd').helper).toMatch(/^Shut in/);
        act(s, 'openUp');
        shutInDone = true;
      }
    }
    expect(s.mode).toBe('td');
    expect(sawLeakOff).toBe(true);
    act(s, 'runCasing');
    const done = cabView(s, 'oilfield', GOOD, 'ecd');
    expect(done.done?.rows.length).toBeGreaterThan(3);
    checkWords(done, 'done');
    checkWords(cabView(s, 'metric', GOOD, 'ecd'), 'done, metric');
  });

  it('says when the hole pressure leaves the mud window', () => {
    const s = createTour('practice', 'verdict');
    s.holeDepthFt = 4700; // in the pay sand, pore 11.3 ppg
    s.mud.ppg = 10.2;
    s.mud.targetPpg = 10.2;
    s.column = createColumn(geometryOf(s), 10.2);
    step(s, { ...GOOD, gpm: 0 }, 1);
    expect(cabView(s, 'oilfield', GOOD, 'ecd').helper).toContain('under the pore pressure');
  });
});
