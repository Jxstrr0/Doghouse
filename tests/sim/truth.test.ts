import { describe, expect, it } from 'vitest';
import { REGIONS, WELLS } from '../../src/sim/data';
import { createStreams } from '../../src/sim/rng';
import { drawTruth, forecastTruth, trueLayerAt, withShoe, withTransition, type TrueLayer } from '../../src/sim/truth';

const practice = WELLS.practice!;
const esker = REGIONS.esker!;

function truthFor(seed: string) {
  return drawTruth(practice, esker, createStreams(seed).rock);
}

/** A plain two-layer well for the transition and shoe sums. */
function twoLayers(): TrueLayer[] {
  const base = { permeable: false, cPerm: 0, cLoss: 0.002, rock: 'shale' as const, fluid: 'water' as const };
  return [
    { ...base, topFt: 0, baseFt: 1000, porePpg: 9, fracPpg: 14, source: 0 },
    { ...base, topFt: 1000, baseFt: 2000, porePpg: 9.5, fracPpg: 14.5, source: 1 },
  ];
}

describe('forecast and truth (plan v2)', () => {
  it('keeps every layer within the region band of the forecast, outside any transition zone', () => {
    for (let i = 0; i < 200; i++) {
      const truth = truthFor(`band${i}`);
      for (const layer of truth.layers) {
        const forecast = practice.layers[layer.source]!;
        const lifted = truth.transition !== null && layer.baseFt > truth.transition.topFt;
        if (lifted) continue;
        expect(Math.abs(layer.porePpg - forecast.porePpg)).toBeLessThanOrEqual(esker.offsetPpg + 1e-9);
        // The fracture side is only ever pushed up, to keep the window open.
        expect(layer.fracPpg - forecast.fracPpg).toBeGreaterThanOrEqual(-esker.offsetPpg - 1e-9);
      }
    }
  });

  it('always leaves the true window at least 0.8 ppg open', () => {
    for (let i = 0; i < 200; i++) {
      for (const layer of truthFor(`open${i}`).layers) expect(layer.fracPpg - layer.porePpg).toBeGreaterThanOrEqual(0.8 - 1e-9);
    }
  });

  it('draws the same well from the same seed, and a different one from another', () => {
    expect(truthFor('same')).toEqual(truthFor('same'));
    expect(truthFor('same').layers[0]!.porePpg).not.toBe(truthFor('other').layers[0]!.porePpg);
  });

  it('hides a transition zone in about a quarter of wells, inside the flagged band', () => {
    let found = 0;
    const seeds = 400;
    for (let i = 0; i < seeds; i++) {
      const zone = truthFor(`zone${i}`).transition;
      if (!zone) continue;
      found++;
      expect(zone.topFt).toBeGreaterThanOrEqual(3300);
      expect(zone.baseFt).toBeLessThanOrEqual(3700 + 1e-9);
      expect(zone.baseFt - zone.topFt).toBeGreaterThanOrEqual(200);
      expect(zone.risePpg).toBeGreaterThanOrEqual(0.5);
      expect(zone.risePpg).toBeLessThanOrEqual(1.5);
    }
    expect(found / seeds).toBeGreaterThan(0.18);
    expect(found / seeds).toBeLessThan(0.32);
  });

  it('climbs the pore pressure straight through a transition zone, and keeps it up below', () => {
    const layers = withTransition(twoLayers(), { topFt: 800, baseFt: 1200, risePpg: 1 });
    expect(trueLayerAt(layers, 500).porePpg).toBe(9);
    // Steps of 50 ft, each at the rise at its middle: 800-850 has 1/16 of it.
    expect(trueLayerAt(layers, 810).porePpg).toBeCloseTo(9 + 1 / 16, 9);
    expect(trueLayerAt(layers, 990).porePpg).toBeCloseTo(9 + 7 / 16, 9);
    expect(trueLayerAt(layers, 1010).porePpg).toBeCloseTo(9.5 + 9 / 16, 9);
    expect(trueLayerAt(layers, 1500).porePpg).toBeCloseTo(10.5, 9);
    // Fracture pressure follows half the rise.
    expect(trueLayerAt(layers, 1500).fracPpg).toBeCloseTo(15, 9);
    // No gaps, no overlaps.
    for (let i = 1; i < layers.length; i++) expect(layers[i]!.topFt).toBe(layers[i - 1]!.baseFt);
  });

  it('gives the first 100 ft under the shoe the shoe\'s own strength', () => {
    const layers = withShoe(twoLayers(), { ft: 950, strengthPpg: 13, lossFactor: 3 });
    const weak = trueLayerAt(layers, 960);
    expect(weak.fracPpg).toBe(13);
    expect(weak.cLoss).toBeCloseTo(0.006, 9);
    expect(trueLayerAt(layers, 1040).fracPpg).toBe(13);
    expect(trueLayerAt(layers, 1060).fracPpg).toBe(14.5);
    expect(trueLayerAt(layers, 900).fracPpg).toBe(14);
    for (let i = 1; i < layers.length; i++) expect(layers[i]!.topFt).toBe(layers[i - 1]!.baseFt);
  });

  it('can set the truth to the forecast exactly', () => {
    const truth = forecastTruth(practice);
    expect(truth.transition).toBeNull();
    truth.layers.forEach((l, i) => expect(l.porePpg).toBe(practice.layers[i]!.porePpg));
  });
});
