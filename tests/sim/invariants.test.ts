// Sim invariants (plan v2): whatever the driller does, fluid is never made
// or lost by the model itself, no reading goes NaN or negative, heavier mud
// always means more bottomhole pressure, and the same seed and inputs always
// give the same well. Every physics change must keep these green.

import { describe, expect, it } from 'vitest';
import { createColumn, liquidBbl, volumeBbl } from '../../src/sim/column';
import { Rng } from '../../src/sim/rng';
import { act, createTour, geometryOf, step, type Action, type Inputs, type TourState } from '../../src/sim/tour';

/** A careless driller: random fader moves and buttons, from a seeded stream. */
function randomDriller(seed: string, seconds: number, check: (s: TourState, i: number) => void): TourState {
  const s = createTour('practice', seed);
  const r = Rng.fromSeed(`driller:${seed}`);
  let inputs: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 10.4, chokeOpen: 0 };
  const buttons: Action[] = ['flowCheck', 'shutIn', 'openUp', 'bitTrip'];
  for (let i = 0; i < seconds && s.mode !== 'done' && s.mode !== 'lost'; i++) {
    if (r.chance(0.01)) {
      inputs = {
        wobKlb: r.range(0, 50),
        rpm: r.range(0, 200),
        gpm: r.chance(0.2) ? 0 : r.range(100, 1100),
        mudTargetPpg: r.range(9.5, 12.5),
        chokeOpen: r.range(0, 1),
      };
    }
    if (r.chance(0.002)) act(s, r.pick(buttons));
    step(s, inputs, 1);
    check(s, i);
  }
  return s;
}

function numbers(value: unknown, path: string, out: [string, number][] = []): [string, number][] {
  if (typeof value === 'number') out.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => numbers(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) numbers(v, `${path}.${k}`, out);
  return out;
}

describe('sim invariants', () => {
  for (const seed of ['inv-a', 'inv-b', 'inv-c']) {
    it(`never goes NaN or negative where it can't (${seed})`, { timeout: 30_000 }, () => {
      randomDriller(seed, 8 * 3600, (s, i) => {
        if (i % 60 !== 0) return;
        for (const [path, n] of numbers(s, 'state')) {
          expect(Number.isFinite(n), `${path} = ${n} at ${i}s`).toBe(true);
        }
        const live = s.live;
        for (const key of ['sppPsi', 'bhpPsi', 'casingPsi', 'sidppPsi', 'flowOutBblMin', 'influxBblMin', 'lossBblMin'] as const) {
          expect(live[key], `${key} at ${i}s`).toBeGreaterThanOrEqual(0);
        }
        expect(s.surfacePsi).toBeGreaterThanOrEqual(0);
        for (const slug of [...s.column.string, ...s.column.annulus]) {
          expect(slug.bbl).toBeGreaterThan(0);
          expect(slug.ppg).toBeGreaterThanOrEqual(0);
        }
        expect(s.column.annulus.length).toBeLessThanOrEqual(40);
      });
    });
  }

  it('keeps every bbl of liquid: what is in the hole and the pit only changes by kicks and losses', () => {
    // An oil kick (no gas, so no volume change with pressure) and losses,
    // shut in and open, pumping and still, with no new hole drilled.
    const s = createTour('practice', 'ledger');
    s.holeDepthFt = 4650;
    s.mud.ppg = 11.1; // holds the gassy dolomite (11.0), not the oil sand (11.3) with the pumps off
    s.column = createColumn(geometryOf(s), 11.1);
    s.mode = 'td'; // nothing drilled, so the hole stays the same size
    const total = (): number => liquidBbl(s.column) + s.pit.gainBbl - s.pit.influxBbl + s.pit.lossBbl;
    const start = total();
    const plan: [number, Partial<Inputs>, Action | null][] = [
      [600, { gpm: 0 }, null],
      [1, {}, 'shutIn'],
      [600, { gpm: 0 }, null],
      [900, { gpm: 130, chokeOpen: 0.5 }, null],
      [1, {}, 'openUp'],
      [600, { gpm: 600 }, null],
    ];
    for (const [seconds, change, button] of plan) {
      if (button) act(s, button);
      const inputs: Inputs = { wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: 11.1, chokeOpen: 0, ...change };
      for (let i = 0; i < seconds; i++) step(s, inputs, 1);
      expect(s.column.annulus.every((x) => x.fluid !== 'gas')).toBe(true);
      expect(total()).toBeCloseTo(start, 6);
    }
    expect(s.pit.influxBbl).toBeGreaterThan(1);
  });

  it('keeps the string full and the annulus no fuller than its room, open', () => {
    const s = randomDriller('full', 2 * 3600, () => undefined);
    const geo = geometryOf(s);
    expect(volumeBbl(s.column.string)).toBeCloseTo(geo.depthFt * geo.stringBblPerFt, 6);
    // (A well lost with the BOP shut keeps its squeeze.)
    if (s.mode !== 'shutIn' && s.lost?.reason !== 'bop') expect(volumeBbl(s.column.annulus)).toBeLessThanOrEqual(geo.depthFt * geo.annulusBblPerFt + 1e-6);
  });

  it('gives more bottomhole pressure for heavier mud', () => {
    let last = 0;
    for (const ppg of [9.5, 10, 10.5, 11, 11.5, 12]) {
      const s = createTour('practice', 'mw');
      s.holeDepthFt = 2000;
      s.mud.ppg = ppg;
      s.column = createColumn(geometryOf(s), ppg);
      step(s, { wobKlb: 0, rpm: 0, gpm: 500, mudTargetPpg: ppg, chokeOpen: 0 }, 1);
      expect(s.live.bhpPsi).toBeGreaterThan(last);
      last = s.live.bhpPsi;
    }
  });

  it('plays the same well from the same seed and inputs, even through kicks and shut-ins', { timeout: 30_000 }, () => {
    const a = randomDriller('same', 4 * 3600, () => undefined);
    const b = randomDriller('same', 4 * 3600, () => undefined);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
