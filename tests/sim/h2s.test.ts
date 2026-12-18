// Sour gas (docs/rules/COLDSPRING.md, section 3; src/sim/h2s.ts): the
// shakers' reading, breathing air, the 50 ppm stop, scavenger and exposures.

import { afterEach, describe, expect, it } from 'vitest';
import economy from '../../src/data/tuning/economy.json';
import { lamps } from '../../src/sim/alarms';
import { createColumn } from '../../src/sim/column';
import { forgetSavedWells, layerAt, useSavedWell, WELLS, type WellSpec } from '../../src/sim/data';
import { drilledSourness, openSourness, sourWell, treatDue } from '../../src/sim/h2s';
import h2sTuning from '../../src/data/tuning/h2s.json';
import { forecastTruth, trueLayerAt } from '../../src/sim/truth';
import { act, createTour, geometryOf, getWell, spent, step, type Inputs, type TourState } from '../../src/sim/tour';
import { settle } from '../../src/game/economy';

afterEach(() => forgetSavedWells());

/** The practice well with its deep dolomite gas (4,300 to 4,600 ft) sour at 2 ppm a gas unit. */
const practice = WELLS.practice as WellSpec;
const sour: WellSpec = {
  ...practice,
  id: 'practiceSour',
  layers: practice.layers.map((l, i) => (i === 9 ? { ...l, sour: 2 } : l)),
};

const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 11.6, chokeOpen: 0 };

/** A tour on the sour well with the bit at a depth, the intermediate casing set and the truth as forecast. */
function sourTour(depthFt: number): TourState {
  useSavedWell(sour);
  const s = createTour('practiceSour', 'h2s');
  const well = getWell(s.wellId);
  s.truth = forecastTruth(well);
  s.holeDepthFt = depthFt;
  s.nextConnectionFt = depthFt + 31;
  s.mud.ppg = 11.6;
  s.mud.targetPpg = 11.6;
  const passed = well.casingPoints.filter((ft) => ft < depthFt);
  s.casing = { next: passed.length, paid: false };
  const shoeFt = passed.at(-1) ?? well.shoeFt;
  const frac = trueLayerAt(s.truth.layers, shoeFt).fracPpg;
  s.shoe = { ft: shoeFt, strengthPpg: frac, testedPpg: frac, forecastPpg: layerAt(well, shoeFt).fracPpg, poorCement: false, broken: false };
  s.column = createColumn(geometryOf(s), 11.6);
  return s;
}

/** Holds the gas at the shakers at a number of units (no wander, no arrivals). */
function holdGas(s: TourState, units: number): void {
  s.gas.backgroundUnits = units;
  s.gas.creepUnits = 0;
  s.gas.arrivedUnits = 0;
  s.gas.parcels = [];
  s.gas.nextWanderAt = Infinity;
}

describe('the H2S reading', () => {
  it('is named in the toolpush’s briefing on a sour well, and not on a sweet one', () => {
    const s = sourTour(4400);
    const call = s.radio.calls.find((c) => c.key === 'radio.h2sBriefing');
    expect(call?.params.depthFt).toBe(Math.round(sour.layers[9]!.topFt / 100) * 100);
    expect(createTour('practice', 'sweet').radio.calls.some((c) => c.key === 'radio.h2sBriefing')).toBe(false);
  });

  it('comes from the sourest layer the bit has opened below the shoe', () => {
    expect(sourWell(sour)).toBe(true);
    expect(sourWell(practice)).toBe(false);
    expect(openSourness(sour, 2950, 4200)).toBe(0);
    expect(openSourness(sour, 2950, 4400)).toBe(2);
    // Casing over the sour zone shuts it off.
    expect(openSourness(sour, 4650, 4700)).toBe(0);
  });

  it('climbs as the bit drills into the sour layer, but a kick’s gas is sour at once', () => {
    const top = sour.layers[9]!.topFt;
    const ramp = h2sTuning.rampFt;
    expect(drilledSourness(sour, 2950, top)).toBe(0);
    expect(drilledSourness(sour, 2950, top + ramp / 4)).toBeCloseTo(0.5, 9);
    expect(drilledSourness(sour, 2950, top + ramp)).toBeCloseTo(2, 9);
    expect(openSourness(sour, 2950, top + ramp / 4)).toBe(2);
    // On the tour: background gas reads a quarter strength, kick gas full.
    const s = sourTour(top + ramp / 4);
    holdGas(s, 20);
    const circulate = { ...GOOD, wobKlb: 0, rpm: 0 };
    step(s, circulate, 1);
    expect(s.h2s.rawPpm).toBeCloseTo(20 * 0.5, 6);
    // Pumps off: no returns, so the background gas doesn't reach the sensor.
    step(s, { ...circulate, gpm: 0 }, 1);
    expect(s.h2s.rawPpm).toBe(0);
    s.gas.backgroundUnits = 0;
    s.gas.arrivedUnits = 20;
    s.gas.nextWanderAt = Infinity;
    step(s, circulate, 1);
    expect(s.h2s.rawPpm).toBeGreaterThan(20 * 2 * 0.99);
  });

  it('reads gas units times the layer’s ppm, lights the lamp amber at 10 and red at 15', () => {
    const s = sourTour(4400);
    holdGas(s, 6);
    step(s, GOOD, 1);
    expect(s.h2s.ppm).toBeCloseTo(12, 6);
    expect(lamps(s).h2s).toBe('warn');
    expect(s.radio.calls.some((c) => c.key === 'radio.h2sWarn')).toBe(true);
    expect(treatDue(s)).toBe(true);
    holdGas(s, 8);
    step(s, GOOD, 1);
    expect(lamps(s).h2s).toBe('danger');
  });

  it('reads a fifth of it while the well is shut in (the gas goes to the flare)', () => {
    const s = sourTour(4400);
    holdGas(s, 20);
    act(s, 'shutIn');
    step(s, GOOD, 1);
    expect(s.h2s.ppm).toBeCloseTo(40 * h2sTuning.throughChokeShare, 6);
  });
});

describe('breathing air', () => {
  it('goes on a couple of minutes after the 15 ppm call and comes off after a quarter hour clear', () => {
    const s = sourTour(4400);
    holdGas(s, 10); // 20 ppm
    step(s, GOOD, 1);
    expect(s.h2s.masks).toBe('donning');
    expect(s.radio.calls.some((c) => c.key === 'radio.h2sMasks')).toBe(true);
    expect(s.radio.calls.some((c) => c.key === 'radio.h2sOnAir')).toBe(false);
    for (let i = 0; i < h2sTuning.maskUpMinutes * 60; i++) step(s, GOOD, 1);
    expect(s.h2s.masks).toBe('on');
    // The floorhand says they're on air, once.
    expect(s.radio.calls.filter((c) => c.key === 'radio.h2sOnAir')).toHaveLength(1);
    holdGas(s, 2); // 4 ppm
    for (let i = 0; i < h2sTuning.maskClearMinutes * 60 + 2; i++) {
      holdGas(s, 2);
      step(s, GOOD, 1);
    }
    expect(s.h2s.masks).toBe('off');
    expect(s.radio.calls.some((c) => c.key === 'radio.h2sClear')).toBe(true);
  });

  it('slows connections while the crew is on air', () => {
    const s = sourTour(4400);
    s.h2s.masks = 'on';
    s.nextConnectionFt = s.holeDepthFt + 0.5;
    holdGas(s, 5);
    for (let i = 0; i < 120 && s.mode !== 'connection'; i++) step(s, GOOD, 1);
    expect(s.mode).toBe('connection');
    expect(s.modeSecondsLeft).toBeGreaterThan(4 * 60 * h2sTuning.maskConnectionFactor - 5);
  });
});

describe('an H2S exposure', () => {
  it('is a recordable when the reading passes 100 ppm before the crew is on air, and costs 10 reputation', () => {
    const s = sourTour(4400);
    holdGas(s, 60); // 120 ppm at once
    step(s, GOOD, 1);
    const exposure = s.crew.incidents.find((i) => i.what === 'gasExposure');
    expect(exposure).toMatchObject({ kind: 'recordable', task: 'sourGas', cause: 'noBreathingAir' });
    expect(s.h2s.masks).toBe('on');
    expect(s.radio.calls.some((c) => c.key === 'radio.h2sExposure')).toBe(true);
    // Only one: the rest of the crew is on air now.
    step(s, GOOD, 1);
    expect(s.crew.incidents.filter((i) => i.what === 'gasExposure')).toHaveLength(1);
    const reasons = settle(s).reputation.reasons;
    expect(reasons).toContainEqual({ id: 'h2sExposure', change: economy.reputation.h2sExposure });
    expect(reasons.some((r) => r.id === 'recordable')).toBe(false);
  });

  it('doesn’t happen once the crew is on air', () => {
    const s = sourTour(4400);
    s.h2s.masks = 'on';
    holdGas(s, 60);
    step(s, GOOD, 1);
    expect(s.crew.incidents.some((i) => i.what === 'gasExposure')).toBe(false);
  });
});

describe('the 50 ppm stop and scavenger', () => {
  it('stops drilling until the mud holds scavenger, then scavenger catches nine tenths', () => {
    const s = sourTour(4400);
    s.h2s.masks = 'on';
    holdGas(s, 30); // 60 ppm
    step(s, GOOD, 1);
    expect(s.h2s.stopped).toBe(true);
    expect(s.radio.calls.some((c) => c.key === 'radio.h2sStop')).toBe(true);
    const depth = s.holeDepthFt;
    step(s, GOOD, 1);
    expect(s.live.wobKlb).toBe(0);
    expect(s.holeDepthFt).toBe(depth);

    // Treat the mud: paid for the pits and the hole.
    const before = spent(s);
    expect(act(s, 'treatMud')).toBe(true);
    expect(act(s, 'treatMud')).toBe(false); // already mixing
    const geo = geometryOf(s);
    const holeBbl = geo.depthFt * (geo.stringBblPerFt + geo.annulusBblPerFt);
    expect(spent(s) - before).toBeCloseTo((h2sTuning.pitsBbl + holeBbl) * h2sTuning.scavengerDollarsPerBbl, 0);
    for (let i = 0; i < h2sTuning.treatMinutes * 60 + 2; i++) {
      holdGas(s, 30);
      step(s, GOOD, 1);
    }
    expect(s.h2s.scavenger).toBeGreaterThan(0);
    expect(s.h2s.ppm).toBeCloseTo(60 * (1 - h2sTuning.scavengerEfficiency), 6);
    expect(s.h2s.stopped).toBe(false);
    expect(s.radio.calls.some((c) => c.key === 'radio.h2sGo')).toBe(true);
    expect(treatDue(s)).toBe(false);
  });

  it('is used up by the raw H2S while the pumps run', () => {
    const s = sourTour(4400);
    s.h2s.masks = 'on';
    s.h2s.scavenger = 10;
    s.nextConnectionFt = s.holeDepthFt + 1000; // no connection to stop the pumps
    holdGas(s, 50); // 100 ppm raw: 10 ppm-hours lasts 6 minutes
    for (let i = 0; i < 300; i++) step(s, GOOD, 1);
    expect(s.h2s.scavenger).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) step(s, GOOD, 1);
    expect(s.h2s.scavenger).toBe(0);
    expect(s.h2s.ppm).toBeCloseTo(100, 6);
  });

  it('reads nothing on a sweet well', () => {
    const s = createTour('practice', 'sweet');
    holdGas(s, 300);
    step(s, GOOD, 1);
    expect(s.h2s.ppm).toBe(0);
    expect(lamps(s).h2s).toBe('off');
  });
});
