// The screen's words: what cabView() hands the page, in both unit systems,
// through a whole tour. No unfilled {slot}, no NaN, no "undefined".

import { describe, expect, it } from 'vitest';
import { createColumn } from '../../src/sim/column';
import { forgetSavedWells, useSavedWell } from '../../src/sim/data';
import { LATERAL } from '../sim/helpers/lateral';
import { act, createTour, geometryOf, step, type Inputs, type TourState } from '../../src/sim/tour';
import { formatter, type Units } from '../../src/ui/format';
import { GAUGES, cabView, radioView, type CabView } from '../../src/ui/view';
import { afterEach } from 'vitest';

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

describe('the weight indicator and the brake handle', () => {
  it('reads the hook load, the off-bottom weight and the weight on bit', () => {
    const s = createTour('practice', 'weight');
    step(s, GOOD, 1);
    const w = cabView(s, 'oilfield', GOOD, 'ecd').weight;
    expect(w.maxKlb).toBe(150); // the single's hook load rating tops the scale
    expect(w.offBottomKlb).toBeGreaterThan(w.hookKlb); // weight on the bit comes off the hook
    // Within a klb or so: the rotating string's drag moves the hook a little too.
    expect(Math.abs(w.offBottomKlb - w.hookKlb - s.live.wobKlb)).toBeLessThan(1);
    expect(w.wob).toBe('35');
    expect(w.hook).toMatch(/^klb · hook \d+$/);
    expect(cabView(s, 'metric', GOOD, 'ecd').weight.hook).toMatch(/^kdaN · hook [\d,.]+$/);
  });

  it('warns past the bit\u2019s top weight', () => {
    const s = createTour('practice', 'weight-warn');
    step(s, { ...GOOD, wobKlb: 50 }, 1);
    expect(cabView(s, 'oilfield', GOOD, 'ecd').weight.level).toBe('off');
    s.live.wobKlb = 55;
    expect(cabView(s, 'oilfield', GOOD, 'ecd').weight.level).toBe('warn');
  });

  it('says how fast the block comes down, or that the brake is set', () => {
    const s = createTour('practice', 'brake');
    step(s, GOOD, 1);
    expect(cabView(s, 'oilfield', { ...GOOD, brakeRelease: 0 }, 'ecd').brake).toMatchObject({ readout: 'Set', disabled: false });
    const half = cabView(s, 'oilfield', { ...GOOD, brakeRelease: 0.5 }, 'ecd').brake;
    expect(half.readout).toBe('900 ft/hr'); // 60 ft/min x 0.5 squared
    expect(half.spoken).toContain('50% off');
  });

  it('hands the string to the crew off the drilling clock', () => {
    const s = createTour('practice', 'brake-crew');
    step(s, GOOD, 1);
    act(s, 'flowCheck');
    const b = cabView(s, 'oilfield', { ...GOOD, brakeRelease: 0.5 }, 'ecd').brake;
    expect(b.disabled).toBe(true);
    expect(b.readout).toBe('Crew\u2019s got it');
  });
});

describe('the section gauge', () => {
  afterEach(() => forgetSavedWells());
  const ROTATE: Inputs = { wobKlb: 30, rpm: 120, gpm: 600, mudTargetPpg: 11.2, chokeOpen: 0 };

  it('shows only on a directional well', () => {
    const vertical = createTour('practice', 'section-v');
    expect(cabView(vertical, 'oilfield', GOOD, 'inc').directional).toBe(false);
    // A section gauge left selected from an earlier lateral falls back to the pit.
    expect(cabView(vertical, 'oilfield', GOOD, 'dd').helper).toBe(cabView(vertical, 'oilfield', GOOD, 'pit').helper);
  });

  it('reads the inclination, the zone, the toolface and the DD call, and flips the toolface', () => {
    useSavedWell(LATERAL);
    const s = createTour('lateral-test', 'section');
    for (let i = 0; i < 600; i++) step(s, ROTATE, 1); // past the KOP: the DD has called a slide
    const v = cabView(s, 'oilfield', ROTATE, 'dd');
    expect(v.directional).toBe(true);
    expect(v.gauges.tf.text).toBe('HI');
    expect(v.gauges.dd.unit).toBe('ft HI');
    expect(Number(v.gauges.dd.text)).toBeGreaterThan(0);
    expect(v.helper).toContain('high side');
    expect(v.zoneBand).toEqual({ from: -125, to: 125 });
    expect(act(s, 'toolface')).toBe(true);
    const flipped = cabView(s, 'oilfield', ROTATE, 'tf');
    expect(flipped.gauges.tf.text).toBe('LO');
    expect(flipped.gauges.tf.level).toBe('warn'); // the DD wants high side
    expect(flipped.helper).toContain('low side');
    for (const units of ['oilfield', 'metric'] as const) for (const g of GAUGES) checkWords(cabView(s, units, ROTATE, g), `section ${units} ${g}`);
  });

  it('blanks the inclination and zone while the MWD is too hot (docs/rules/OSSARA.md, section 4)', () => {
    useSavedWell(LATERAL);
    const s = createTour('lateral-test', 'section-dark');
    s.heat.bottomF = 400;
    step(s, ROTATE, 1);
    const v = cabView(s, 'oilfield', ROTATE, 'zone');
    expect(v.gauges.inc.text).toBe('--');
    expect(v.gauges.zone.text).toBe('--');
    expect(v.gauges.zone.level).toBe('warn');
    expect(v.helper).toContain('too hot');
    expect(cabView(s, 'oilfield', ROTATE, 'inc').helper).toContain('too hot');
    // The radio's temperature follows the units switch.
    const dark = s.radio.calls.find((c) => c.key === 'radio.mwdDark')!;
    expect(radioView(dark, formatter('metric')).text).toContain('\u00b0C');
    for (const g of GAUGES) checkWords(cabView(s, 'metric', ROTATE, g), `dark ${g}`);
  });
});
