// Rig kit and assists in the well model (save version 8): what each upgrade
// and each assist changes, and that a tour without them plays as before.

import { describe, expect, it } from 'vitest';
import { lamps } from '../../src/sim/alarms';
import { NO_ASSISTS, setAssists } from '../../src/sim/assists';
import { steadyFastDrops, timeScale } from '../../src/sim/clock';
import { createColumn } from '../../src/sim/column';
import { layerAt } from '../../src/sim/data';
import type { KitItem } from '../../src/sim/kit';
import { forecastTruth, trueLayerAt } from '../../src/sim/truth';
import { createTour, FREE_PLAY_KIT, geometryOf, getWell, rigOf, shownGasUnits, step, type Inputs, type TourState } from '../../src/sim/tour';

const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 11.5, chokeOpen: 0 };

function run(state: TourState, inputs: Inputs, seconds: number): void {
  for (let i = 0; i < seconds; i++) step(state, inputs, 1);
}

/** The bit at a depth with the truth set to the forecast (as in tour.test.ts). */
function placeAt(state: TourState, depthFt: number, mudPpg: number): void {
  const well = getWell(state.wellId);
  state.truth = forecastTruth(well);
  state.holeDepthFt = depthFt;
  state.nextConnectionFt = depthFt + 31;
  state.mud.ppg = mudPpg;
  state.mud.targetPpg = mudPpg;
  state.column = createColumn(geometryOf(state), mudPpg);
  const passed = well.casingPoints.filter((ft) => ft < depthFt);
  const shoeFt = passed.at(-1) ?? well.shoeFt;
  const frac = trueLayerAt(state.truth.layers, shoeFt).fracPpg;
  state.casing = { next: passed.length, paid: false };
  state.shoe = { ft: shoeFt, strengthPpg: frac, testedPpg: frac, forecastPpg: layerAt(well, shoeFt).fracPpg, poorCement: false, broken: false };
}

const kit = (...ids: KitItem['id'][]): KitItem[] => ids.map((id) => ({ id, secondHand: false }));

describe('free play', () => {
  it('runs on the free-play rig with no assists', () => {
    const s = createTour('practice', 'free');
    expect(s.kit).toEqual(FREE_PLAY_KIT);
    expect(s.assists).toEqual(NO_ASSISTS);
    expect(s.assistedEver).toBe(false);
  });
});

describe('the pit sensors', () => {
  it('without them, the derrickhand calls the pit every 15 minutes, rounded to 5 bbl', () => {
    const s = createTour('practice', 'pvt', undefined, []);
    run(s, GOOD, 30); // the first reading, half a minute in
    expect(s.pit.nextReadAt).toBe(30 + 15 * 60);
    s.pit.gainBbl = 7.4;
    run(s, GOOD, 60);
    expect(s.pit.shownBbl).toBe(0);
    s.pit.nextReadAt = s.seconds;
    run(s, GOOD, 1);
    expect(s.pit.shownBbl).toBe(5);
    expect(s.radio.calls.some((c) => c.key === 'radio.pitCallUp')).toBe(true);
  });

  it('with them, the gauge reads the gain every 30 s, unrounded', () => {
    const s = createTour('practice', 'pvt', undefined, kit('pvt'));
    placeAt(s, 4650, 10.9);
    run(s, { ...GOOD, mudTargetPpg: 10.9 }, 61);
    expect(s.pit.shownBbl).toBeGreaterThan(0);
    expect(s.pit.shownBbl % 5).not.toBe(0);
  });
});

describe('the gas detector', () => {
  it('shows gas live; without it, the readout and the GAS lamp follow the mud hand every 15 minutes', () => {
    const live = createTour('practice', 'gas', undefined, kit('gasDetector'));
    const read = createTour('practice', 'gas', undefined, []);
    for (const s of [live, read]) {
      run(s, GOOD, 1);
      s.gas.arrivedUnits = 400;
      run(s, GOOD, 1);
    }
    expect(shownGasUnits(live)).toBeGreaterThan(300);
    expect(lamps(live).gas).not.toBe('off');
    // The mud hand read it at the start, before the gas came.
    expect(shownGasUnits(read)).toBeLessThan(100);
    expect(lamps(read).gas).toBe('off');
    read.gas.nextReadAt = read.seconds;
    run(read, GOOD, 1);
    expect(shownGasUnits(read)).toBeGreaterThan(300);
    expect(lamps(read).gas).not.toBe('off');
  });
});

describe('rig kit', () => {
  it('the iron roughneck halves the connection, the extra pump raises the pump range', () => {
    const s = createTour('practice', 'rn', undefined, kit('ironRoughneck', 'extraPump'));
    expect(rigOf(s).connectionMinutes).toBe(2);
    expect(rigOf(s).gpm[1]).toBe(1650);
    s.nextConnectionFt = s.holeDepthFt + 1;
    for (let i = 0; i < 600 && s.mode !== 'connection'; i++) step(s, GOOD, 1);
    expect(s.mode).toBe('connection');
    expect(s.modeSecondsLeft).toBeLessThanOrEqual(120);
  });

  it('better shakers slow the mud creep', () => {
    const plain = createTour('practice', 'sh', undefined, []);
    const shakers = createTour('practice', 'sh', undefined, kit('shakers'));
    run(plain, { ...GOOD, mudTargetPpg: plain.mud.ppg }, 1200);
    run(shakers, { ...GOOD, mudTargetPpg: shakers.mud.ppg }, 1200);
    const drilled = plain.holeDepthFt - getWell('practice').startDepthFt;
    expect(drilled).toBeGreaterThan(100);
    expect(shakers.mud.ppg).toBeLessThan(plain.mud.ppg);
  });
});

describe('assists', () => {
  it('latch the Assisted mark once any is on', () => {
    const s = createTour('practice', 'a');
    setAssists(s, { ...NO_ASSISTS, killCoach: true });
    setAssists(s, NO_ASSISTS);
    expect(s.assists.killCoach).toBe(false);
    expect(s.assistedEver).toBe(true);
  });

  it('Slower kicks halves the influx', () => {
    const a = createTour('practice', 'slow');
    const b = createTour('practice', 'slow');
    setAssists(b, { ...NO_ASSISTS, slowerKicks: true });
    for (const s of [a, b]) {
      placeAt(s, 4650, 10.9);
      run(s, { ...GOOD, mudTargetPpg: 10.9 }, 10);
    }
    expect(a.live.influxBblMin).toBeGreaterThan(0);
    expect(b.pit.influxBbl / a.pit.influxBbl).toBeCloseTo(0.5, 1);
  });

  it('Auto flow check watches the well before every connection, at the crew pace', () => {
    const s = createTour('practice', 'afc');
    setAssists(s, { ...NO_ASSISTS, autoFlowCheck: true });
    s.nextConnectionFt = s.holeDepthFt + 1;
    for (let i = 0; i < 600 && s.mode === 'drilling'; i++) step(s, GOOD, 1);
    expect(s.mode).toBe('flowCheck');
    expect(s.flowCheck.thenConnection).toBe(true);
    expect(timeScale(s, 'normal')).toBe(240);
    for (let i = 0; i < 600 && s.mode === 'flowCheck'; i++) step(s, GOOD, 1);
    expect(s.mode).toBe('connection');
    expect(s.radio.calls.some((c) => c.key === 'radio.flowCheckStatic')).toBe(true);
  });

  it('Early calls speaks up at a smaller pit gain', () => {
    const s = createTour('practice', 'early');
    setAssists(s, { ...NO_ASSISTS, earlyCalls: true });
    s.pit.shownBbl = 3.5;
    s.pit.nextReadAt = Infinity;
    step(s, { ...GOOD, wobKlb: 0 }, 1);
    expect(s.radio.calls.some((c) => c.key === 'radio.pitGain')).toBe(true);
  });

  it('Steady fast mode turns fast off on a warning sign', () => {
    const s = createTour('practice', 'steady');
    s.pit.shownBbl = 6;
    expect(steadyFastDrops(s, 'fast')).toBe(false);
    setAssists(s, { ...NO_ASSISTS, steadyFast: true });
    expect(steadyFastDrops(s, 'fast')).toBe(true);
    expect(steadyFastDrops(s, 'normal')).toBe(false);
  });
});
