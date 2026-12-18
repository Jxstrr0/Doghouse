import { describe, expect, it } from 'vitest';
import { lamps, slowsClock } from '../../src/sim/alarms';
import { advance, crewClock, recentCrewCall, timeScale, wallClock } from '../../src/sim/clock';
import { createColumn } from '../../src/sim/column';
import { layerAt } from '../../src/sim/data';
import { forecastTruth, trueLayerAt } from '../../src/sim/truth';
import { ecdPpg } from '../../src/sim/well';
import {
  act,
  budgetLeft,
  createTour,
  geometryOf,
  getWell,
  spent,
  pitGain,
  step,
  type Inputs,
  type TourState,
} from '../../src/sim/tour';

/** Sensible drilling settings for the practice well. */
const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 11.5, chokeOpen: 0 };

function run(state: TourState, inputs: Inputs, seconds: number): void {
  for (let i = 0; i < seconds; i++) step(state, inputs, 1);
}

/**
 * Puts the bit at a depth (tests only), with the next connection a stand
 * away. The truth is set to the forecast so the tests can use the well
 * file's numbers, and any casing point above the bit is already set, with
 * good cement and a leak-off test that found the rock's own strength.
 */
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

/** Drills on with GOOD settings, running casing at any casing point, until TD. */
function drillToTd(state: TourState, maxRealSeconds: number): number {
  let real = 0;
  while (state.mode !== 'td' && real < maxRealSeconds) {
    if (state.mode === 'casingPoint') act(state, 'runCasing');
    advance(state, GOOD, 0.1, 'normal');
    real += 0.1;
  }
  return real;
}

describe('a tour', () => {
  it('starts at the casing shoe with a briefing on the radio', () => {
    const s = createTour('practice', 'test');
    expect(s.holeDepthFt).toBe(450);
    expect(s.mode).toBe('drilling');
    expect(s.radio.calls[0]?.key).toBe('radio.briefing');
    expect(s.radio.calls[0]?.params).toEqual({ depthFt: 4600, ppg: 11.5 });
  });

  it('drills ahead at a believable rate and stops for connections', () => {
    const s = createTour('practice', 'rate');
    run(s, GOOD, 60);
    expect(s.live.ropFtHr).toBeGreaterThan(400); // shale, new PDC
    expect(s.live.ropFtHr).toBeLessThan(1200);
    expect(s.holeDepthFt).toBeGreaterThan(450);
    // Drill to the first connection: a single rig connects every joint, 31 ft.
    for (let i = 0; i < 3600 && s.mode === 'drilling'; i++) step(s, GOOD, 1);
    expect(s.mode).toBe('connection');
    expect(s.holeDepthFt).toBe(481);
    step(s, GOOD, 1);
    expect(s.live.gpm).toBe(0); // pumps off on a connection
    // No friction with the pumps off: the ECD is just the mud in the annulus.
    expect(s.live.ecdPpg).toBeCloseTo(s.live.annulusPpg, 6);
    run(s, GOOD, 4 * 60);
    expect(s.mode).toBe('drilling');
  });

  it('shows the same ECD as the pressure model', () => {
    const s = createTour('practice', 'ecd');
    run(s, GOOD, 30);
    // Read at the start of the step, before the bit moved a fraction of a foot.
    // (The mud in the annulus, not the pits: drilled solids get to the pits first.)
    expect(s.live.ecdPpg).toBeCloseTo(ecdPpg(s.live.annulusPpg, 850, s.holeDepthFt, s.holeDepthFt), 2);
    // Plan v2's standpipe formula, on the single rig: inside Kick's drilling range.
    expect(s.live.sppPsi).toBeGreaterThan(1500);
    expect(s.live.sppPsi).toBeLessThan(3211);
  });

  it('weights the pits up slowly, and the hole only sees it once it is pumped round', () => {
    const s = createTour('practice', 'mud');
    const start = s.mud.ppg;
    // Pumps off: the hopper still mixes the pits, 0.1 ppg per 10 minutes.
    run(s, { ...GOOD, wobKlb: 0, gpm: 0, mudTargetPpg: 12 }, 600);
    expect(s.mud.ppg - start).toBeCloseTo(0.1, 2);
    expect(s.live.annulusPpg).toBeCloseTo(start, 6);
    // Circulate one string and annulus volume: the heavier mud is all the way round.
    run(s, { ...GOOD, wobKlb: 0, mudTargetPpg: s.mud.ppg }, 60 * 20);
    expect(s.live.annulusPpg).toBeGreaterThan(start + 0.05);
  });

  it('is repeatable: same seed and inputs give the same tour', () => {
    const a = createTour('practice', 'same');
    const b = createTour('practice', 'same');
    run(a, GOOD, 3000);
    run(b, GOOD, 3000);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('survives a save and load mid-tour', () => {
    const a = createTour('practice', 'save');
    run(a, GOOD, 1500);
    const b = JSON.parse(JSON.stringify(a)) as TourState;
    run(a, GOOD, 1500);
    run(b, GOOD, 1500);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});

describe('kicks', () => {
  it('takes a kick in the pay sand with light mud, and the pit shows it late', () => {
    const s = createTour('practice', 'kick');
    placeAt(s, 4650, 10.9);
    run(s, { ...GOOD, mudTargetPpg: 10.9 }, 10);
    expect(s.live.influxBblMin).toBeGreaterThan(0);
    // The gauge only reads every 30 s.
    const early = s.pit.shownBbl;
    expect(pitGain(s)).toBeGreaterThan(early);
    run(s, { ...GOOD, mudTargetPpg: 10.9 }, 30);
    expect(s.pit.shownBbl).toBeGreaterThan(0);
  });

  it('holds the pay sand with mud above its pore pressure', () => {
    const s = createTour('practice', 'held');
    placeAt(s, 4650, 11.5);
    run(s, { ...GOOD, mudTargetPpg: 11.5 }, 120);
    expect(pitGain(s)).toBeCloseTo(0, 6);
  });

  it('kicks on a connection with mud that only holds while pumping', () => {
    const s = createTour('practice', 'conn');
    // 11.1 ppg: ECD about 11.35 holds 11.3 pore pressure while pumping...
    placeAt(s, 4650, 11.1);
    s.nextConnectionFt = 4660; // a few feet to drill before the connection
    const hold: Inputs = { ...GOOD, mudTargetPpg: 11.1 };
    run(s, hold, 5);
    expect(s.live.influxBblMin).toBe(0);
    // ...but not with the pumps off.
    for (let i = 0; i < 600 && s.mode !== 'connection'; i++) step(s, hold, 1);
    step(s, hold, 1);
    expect(s.mode).toBe('connection');
    expect(s.live.influxBblMin).toBeGreaterThan(0);
  });

  it('lights the KICK lamp as the gain grows', () => {
    const s = createTour('practice', 'lamp');
    placeAt(s, 4800 - 5, 9.6);
    s.mode = 'td'; // at TD with the pumps off, nobody watching
    run(s, { ...GOOD, mudTargetPpg: 9.6 }, 3600);
    expect(pitGain(s)).toBeGreaterThan(20);
    expect(lamps(s).kick).toBe('danger');
  });

  it('a flow check finds the flow', () => {
    const s = createTour('practice', 'flow');
    placeAt(s, 4650, 10.9);
    expect(act(s, 'flowCheck')).toBe(true);
    run(s, GOOD, 5 * 60 + 1);
    expect(s.mode).toBe('drilling');
    expect(s.radio.calls.some((c) => c.key === 'radio.flowCheckFlowing')).toBe(true);
  });

  it('the mud logger warns before a sand the mud won\'t hold', () => {
    const s = createTour('practice', 'ahead');
    placeAt(s, 2960, 10.2);
    run(s, { ...GOOD, mudTargetPpg: 10.2 }, 60);
    const call = s.radio.calls.find((c) => c.key === 'radio.lookahead');
    expect(call?.params).toEqual({ rock: 'sandstone', depthFt: 3050, ppg: 10.6 });
  });

  it('a flow check on a dead well says so', () => {
    const s = createTour('practice', 'static');
    placeAt(s, 1000, 10.6);
    act(s, 'flowCheck');
    run(s, GOOD, 5 * 60 + 1);
    expect(s.radio.calls.some((c) => c.key === 'radio.flowCheckStatic')).toBe(true);
  });

  it('shutting in stops the kick and reads the pressures', () => {
    const s = createTour('practice', 'shut');
    placeAt(s, 4650, 10.9);
    run(s, { ...GOOD, mudTargetPpg: 10.9 }, 60);
    expect(act(s, 'shutIn')).toBe(true);
    const stopped: Inputs = { ...GOOD, gpm: 0, mudTargetPpg: 10.9 };
    run(s, stopped, 5 * 60);
    expect(s.live.shutInSettled).toBe(true);
    expect(s.live.influxBblMin).toBeLessThan(0.02);
    // SIDPP = (11.3 - 10.9) x 0.052 x the pay sand's deepest open point.
    // The intermediate shoe at 2,950 ft holds the casing pressure, so
    // nothing leaks away and the reading comes up full.
    const full = (11.3 - 10.9) * 0.052 * s.holeDepthFt;
    expect(s.live.sidppPsi).toBeGreaterThan(full - 3);
    expect(s.live.sidppPsi).toBeLessThan(full + 2);
    expect(s.live.lossBblMin).toBe(0);
    expect(s.live.casingPsi).toBeLessThan(s.live.maaspPsi);
    expect(s.live.sicpPsi).toBeGreaterThan(s.live.sidppPsi);
    expect(s.live.killMudPpg).toBeCloseTo(11.3, 1);
    expect(s.radio.calls.some((c) => c.key === 'radio.shutInRead')).toBe(true);
  });

  it('opening the choke lets the kick flow again', () => {
    const s = createTour('practice', 'choke');
    placeAt(s, 4650, 10.9);
    act(s, 'shutIn');
    run(s, { ...GOOD, gpm: 0, mudTargetPpg: 10.9 }, 300);
    run(s, { ...GOOD, gpm: 0, mudTargetPpg: 10.9, chokeOpen: 1 }, 300);
    expect(s.live.influxBblMin).toBeGreaterThan(0.01);
  });

  it('weighting up through the choke kills the well', () => {
    const s = createTour('practice', 'kill');
    placeAt(s, 4650, 10.9);
    run(s, { ...GOOD, mudTargetPpg: 10.9 }, 60);
    act(s, 'shutIn');
    // Circulate kill weight at a slow rate with the choke part open.
    run(s, { ...GOOD, gpm: 130, mudTargetPpg: 11.6, chokeOpen: 0.45 }, 3 * 3600);
    expect(s.mud.ppg).toBeGreaterThan(11.3);
    expect(s.live.kickInHoleBbl).toBeLessThan(0.5);
    // Stop the pumps, bleed what is trapped, shut the choke and read.
    run(s, { ...GOOD, gpm: 0, mudTargetPpg: 11.6, chokeOpen: 0.45 }, 120);
    run(s, { ...GOOD, gpm: 0, mudTargetPpg: 11.6, chokeOpen: 0 }, 180);
    expect(s.mode).toBe('shutIn');
    expect(s.live.sidppPsi).toBeLessThan(5);
    expect(s.live.casingPsi).toBeLessThan(5);
    expect(act(s, 'openUp')).toBe(true);
    expect(s.radio.calls.at(-1)?.key).toBe('radio.openUpDead');
  });
});

describe('losses, bits and TD', () => {
  it('loses mud and lights LOSS with mud too heavy for the limestone', () => {
    const s = createTour('practice', 'loss');
    placeAt(s, 3900, 14);
    run(s, { ...GOOD, gpm: 1100, mudTargetPpg: 14 }, 120);
    expect(s.live.lossBblMin * 60).toBeGreaterThan(5);
    expect(['warn', 'danger']).toContain(lamps(s).loss);
    // SHOE reads casing pressure, which is zero with the well open.
    expect(lamps(s).shoe).toBe('off');
  });

  it('holds a deep shut-in at the intermediate shoe', () => {
    const s = createTour('practice', 'deep');
    placeAt(s, 4700, 10.6); // pay sand at 11.3 ppg: a kick
    run(s, { ...GOOD, mudTargetPpg: 10.6 }, 120);
    act(s, 'shutIn');
    run(s, { ...GOOD, gpm: 0, mudTargetPpg: 10.6 }, 300);
    // The 2,950 ft shoe, tested to 14.2 ppg, takes
    // (14.2 - 10.6) x 0.052 x 2,950 = 552 psi.
    expect(s.live.maaspPsi).toBeCloseTo(552.2, 0);
    expect(s.live.casingPsi).toBeGreaterThan(0);
    expect(lamps(s).shoe).toBe('off');
    expect(s.shoe.broken).toBe(false);
  });

  it('lights SHOE when a shut-in pushes casing pressure past a weak shoe, which breaks down, and BOP while closed', () => {
    const s = createTour('practice', 'shoe');
    placeAt(s, 4700, 10.6);
    // A poor cement job: the shoe only tested to 11.0 ppg, so it takes
    // (11.0 - 10.6) x 0.052 x 2,950 = 61 psi.
    s.shoe = { ...s.shoe, strengthPpg: 11, testedPpg: 11, poorCement: true };
    run(s, { ...GOOD, mudTargetPpg: 10.6 }, 120);
    act(s, 'shutIn');
    run(s, { ...GOOD, gpm: 0, mudTargetPpg: 10.6 }, 120);
    expect(s.live.casingPsi).toBeGreaterThan(s.live.maaspPsi);
    expect(lamps(s).shoe).toBe('danger');
    expect(lamps(s).bop).toBe('on');
    // Pushed past what it holds, the shoe broke down and now holds less.
    expect(s.shoe.broken).toBe(true);
    expect(s.shoe.testedPpg).toBeCloseTo(10.4, 6);
    expect(s.radio.calls.some((c) => c.key === 'radio.shoeBroken')).toBe(true);
    act(s, 'openUp');
    step(s, GOOD, 1);
    expect(lamps(s).bop).toBe('off');
  });

  it('a bit trip takes about an hour per 1,000 ft and brings a new bit', () => {
    const s = createTour('practice', 'trip');
    placeAt(s, 2000, 11.4);
    s.bit.lifePct = 12;
    const before = budgetLeft(s);
    expect(act(s, 'bitTrip')).toBe(true);
    run(s, GOOD, 2 * 3600 - 10);
    expect(s.mode).toBe('trip');
    run(s, GOOD, 20);
    expect(s.mode).toBe('drilling');
    expect(s.bit.count).toBe(2);
    expect(s.bit.lifePct).toBeGreaterThan(99.9); // a few seconds back on bottom
    expect(before - budgetLeft(s)).toBeGreaterThan(18000);
  });

  it('reaches TD, runs casing and hands the well over', () => {
    const s = createTour('practice', 'td');
    placeAt(s, 4795, 11.5);
    run(s, GOOD, 120);
    expect(s.mode).toBe('td');
    expect(s.holeDepthFt).toBe(4800);
    expect(act(s, 'runCasing')).toBe(true);
    expect(s.mode).toBe('done');
  });

  it('drills the whole practice well, casing point and all, in a 3 to 20 minute tour at normal speed', () => {
    const s = createTour('practice', 'whole');
    const real = drillToTd(s, 3600);
    expect(s.mode).toBe('td');
    expect(s.shoe.ft).toBe(2950);
    expect(s.shoe.testedPpg).not.toBeNull();
    expect(real / 60).toBeGreaterThan(3);
    expect(real / 60).toBeLessThan(20);
    expect(budgetLeft(s)).toBeGreaterThan(0);
  });
});

describe('forecast, truth and casing (plan v2)', () => {
  it('drills a true well that differs from the forecast, and says where the plan flags a transition zone', () => {
    const s = createTour('practice', 'truth');
    expect(s.truth.layers[0]!.porePpg).not.toBe(8.6);
    expect(s.radio.calls.find((c) => c.key === 'radio.transitionFlag')?.params).toEqual({ topFt: 3300, baseFt: 3700 });
  });

  it('shows the forecast window, not the truth', () => {
    const s = createTour('practice', 'window');
    placeAt(s, 4700, 11.5);
    s.truth.layers = s.truth.layers.map((l) => ({ ...l, porePpg: l.porePpg + 0.3 }));
    step(s, GOOD, 1);
    // Forecast pore of the open sands: the pay sand's 11.3. Fracture side:
    // the weakest forecast below the 2,950 ft shoe, the dolomite's 13.2.
    expect(s.live.windowPorePpg).toBe(11.3);
    expect(s.live.windowFracPpg).toBe(13.2);
  });

  it('stops at the casing point, runs and cements casing, then tests the new shoe', () => {
    const s = createTour('practice', 'casing');
    placeAt(s, 2940, 10.4);
    for (let i = 0; i < 600 && s.mode !== 'casingPoint'; i++) step(s, GOOD, 1);
    expect(s.mode).toBe('casingPoint');
    expect(s.holeDepthFt).toBe(2950);
    expect(s.radio.calls.some((c) => c.key === 'radio.casingPoint')).toBe(true);
    expect(act(s, 'flowCheck')).toBe(false);

    const before = spent(s);
    expect(act(s, 'runCasing')).toBe(true);
    // 2,950 ft at $30 plus a $40k cement job.
    expect(spent(s) - before).toBeCloseTo(2950 * 30 + 40000, 6);
    // Trip out and in (1 h per 1,000 ft), run casing (2 h per 1,000 ft), cement (6 h).
    expect(s.modeSecondsLeft / 3600).toBeCloseTo(2.95 * 3 + 6, 6);
    run(s, GOOD, Math.ceil(s.modeSecondsLeft));
    expect(s.mode).toBe('drilling');
    expect(s.shoe.ft).toBe(2950);
    expect(s.shoe.testedPpg).toBeNull();
    // Until the test, MAASP is worked from the forecast at the shoe (14.2),
    // with the 10.4 ppg mud still in the string (the pumps were off).
    step(s, GOOD, 1);
    expect(s.live.maaspPsi).toBeCloseTo((14.2 - 10.4) * 0.052 * 2950, -1);

    // Drill out 10 ft: the crew holds up for the leak-off test.
    for (let i = 0; i < 600 && s.mode === 'drilling'; i++) step(s, GOOD, 1);
    expect(s.mode).toBe('leakOff');
    expect(s.holeDepthFt).toBeCloseTo(2960, 6);
    run(s, GOOD, 30 * 60);
    expect(s.mode).toBe('drilling');
    expect(s.shoe.testedPpg).toBe(s.shoe.strengthPpg);
    const said = s.radio.calls.find((c) => c.key === 'radio.leakOff' || c.key === 'radio.leakOffPoor');
    expect(said).toBeDefined();
  });

  it('charges a casing job once, even if a shut-in interrupts it', () => {
    const s = createTour('practice', 'interrupt');
    placeAt(s, 2950, 10.4);
    s.mode = 'casingPoint';
    act(s, 'runCasing');
    const paid = spent(s);
    run(s, GOOD, 60);
    expect(act(s, 'shutIn')).toBe(true);
    run(s, { ...GOOD, gpm: 0 }, 60);
    act(s, 'openUp');
    expect(s.mode).toBe('casingPoint');
    act(s, 'runCasing');
    expect(spent(s) - paid).toBeLessThan(1000); // only the rig's time
  });

  it('sometimes gets a poor cement job, which tests weaker than the rock', () => {
    let poor = 0;
    for (let i = 0; i < 60; i++) {
      const s = createTour('practice', `cement${i}`);
      placeAt(s, 2950, 10.4);
      s.mode = 'casingPoint';
      act(s, 'runCasing');
      s.modeSecondsLeft = 1;
      step(s, { ...GOOD, gpm: 0 }, 1);
      const rock = trueLayerAt(s.truth.layers, 2950).fracPpg;
      if (s.shoe.poorCement) {
        poor++;
        expect(rock - s.shoe.strengthPpg).toBeGreaterThanOrEqual(0.4);
        expect(rock - s.shoe.strengthPpg).toBeLessThanOrEqual(1.0);
      } else {
        expect(s.shoe.strengthPpg).toBe(rock);
      }
    }
    expect(poor).toBeGreaterThan(2);
    expect(poor).toBeLessThan(20);
  });

  it('warms 0.8 °F per 100 ft from 50 °F at surface in Esker Plains', () => {
    const s = createTour('practice', 'warm');
    placeAt(s, 4000, 11.5);
    step(s, GOOD, 1);
    expect(s.live.temperatureF).toBeCloseTo(50 + 0.8 * 40, 0);
  });
});

describe('the lamp table (plan v2)', () => {
  it('lights KICK amber at a 5 bbl gain and red at 10', () => {
    const s = createTour('practice', 'kicklamp');
    s.pit.shownBbl = 4.9;
    expect(lamps(s).kick).toBe('off');
    s.pit.shownBbl = 5;
    expect(lamps(s).kick).toBe('warn');
    s.pit.shownBbl = 10;
    expect(lamps(s).kick).toBe('danger');
  });

  it('reads GAS over background, LOSS per hour, TEMP, and COST against the budget', () => {
    const s = createTour('practice', 'lamps');
    s.gas.backgroundUnits = 300; // a high background alone lights nothing
    expect(lamps(s).gas).toBe('off');
    s.gas.arrivedUnits = 60;
    expect(lamps(s).gas).toBe('warn');
    s.gas.arrivedUnits = 200;
    expect(lamps(s).gas).toBe('danger');
    s.live.lossBblMin = 6 / 60;
    expect(lamps(s).loss).toBe('warn');
    s.live.temperatureF = 300;
    expect(lamps(s).temp).toBe('danger');
    expect(lamps(s).cost).toBe('off');
    s.money.rig += 0.95 * s.plan.budget - spent(s); // 95% of the budget spent
    expect(lamps(s).cost).toBe('warn');
  });

  it('slows the clock only for KICK, GAS, H2S, LOSS, SHOE, and DRAG at red', () => {
    const s = createTour('practice', 'slows');
    s.bit.lifePct = 5; // BIT red: never slows the clock
    s.live.temperatureF = 290;
    expect(slowsClock(s)).toBe(false);
    s.hole.cuttingsPct = 20; // drag over 20%: amber, still doesn't slow
    expect(lamps(s).drag).toBe('warn');
    expect(slowsClock(s)).toBe(false);
    s.hole.cuttingsPct = 30;
    expect(lamps(s).drag).toBe('danger');
    expect(slowsClock(s)).toBe(true);
    // Running casing the string is out of the hole: DRAG and HOLE rest.
    s.mode = 'casing';
    expect(lamps(s).drag).toBe('off');
    expect(lamps(s).hole).toBe('off');
    expect(slowsClock(s)).toBe(false);
  });
});

describe('game clock (plan v2 speeds)', () => {
  it('runs a game minute per real second, 240x on fast, 10x shut in', () => {
    const s = createTour('practice', 'clock');
    expect(timeScale(s, 'normal')).toBe(60);
    expect(timeScale(s, 'fast')).toBe(240);
    act(s, 'shutIn');
    expect(timeScale(s, 'fast')).toBe(10);
  });

  it('drills twice as fast in Coldspring while nothing is wrong, and caps a kill circulation at 4 real minutes', async () => {
    const { generateWell, templateById } = await import('../../src/sim/templates');
    const { useSavedWell, forgetSavedWells } = await import('../../src/sim/data');
    const { killCirculationScale } = await import('../../src/sim/clock');
    const well = generateWell(templateById('coldspring-04')!, 'pace');
    useSavedWell(well);
    const s = createTour(well.id, 'pace');
    s.mode = 'drilling';
    expect(timeScale(s, 'normal')).toBe(120);
    expect(timeScale(s, 'fast')).toBe(240);
    s.pit.shownBbl = 6; // a warning sign: back to the played clock
    expect(timeScale(s, 'normal')).toBe(60);
    s.killSheet = { strokesToBit: 3000, strokesBitToSurface: 9000, scrSpm: 40 } as typeof s.killSheet;
    expect(killCirculationScale(s)).toBeCloseTo(300 * 60 / (4 * 60), 6); // a 300-minute circulation in 4 real minutes
    forgetSavedWells();
    const p = createTour('practice', 'pace');
    p.mode = 'drilling';
    expect(timeScale(p, 'normal')).toBe(60);
  });

  it('runs routine connections at 240x, played ones at 15x on a warning sign', () => {
    const s = createTour('practice', 'crew');
    s.mode = 'connection';
    s.modeSecondsLeft = 240;
    expect(timeScale(s, 'normal')).toBe(240);
    expect(crewClock(s)).toBe(true);
    s.pit.shownBbl = 6; // a pit gain shows
    expect(timeScale(s, 'normal')).toBe(15);
    expect(crewClock(s)).toBe(false);
  });

  it('plays a flow check at 15x and drops a trip to played time on a warning sign', () => {
    const s = createTour('practice', 'modes');
    act(s, 'flowCheck');
    expect(timeScale(s, 'fast')).toBe(15);
    s.mode = 'trip';
    expect(timeScale(s, 'normal')).toBe(240);
    s.gas.arrivedUnits = 120;
    expect(timeScale(s, 'normal')).toBe(60);
  });

  it('drops fast back to played time on an early sign or a crew call', () => {
    const s = createTour('practice', 'slow');
    s.bit.lifePct = 5; // BIT doesn't slow the clock
    expect(timeScale(s, 'fast')).toBe(240);
    s.radio.calls.push({ id: 99, atSeconds: s.seconds, speaker: 'mudLogger', key: 'radio.gas', params: {}, urgency: 'warn' });
    expect(recentCrewCall(s)).toBe(true);
    expect(timeScale(s, 'fast')).toBe(60);
    s.seconds += 301;
    expect(timeScale(s, 'fast')).toBe(240);
    s.pit.shownBbl = 5; // KICK amber
    expect(timeScale(s, 'fast')).toBe(60);
  });

  it('advances by real time', () => {
    const s = createTour('practice', 'adv');
    expect(advance(s, GOOD, 1, 'normal')).toBeCloseTo(60, 6);
    expect(s.seconds).toBeCloseTo(60, 6);
  });

  it('shows the wall clock from the well start', () => {
    const s = createTour('practice', 'wall');
    expect(wallClock(s)).toEqual({ month: 11, day: 2, hour: 6, minute: 0 });
    run(s, { ...GOOD, wobKlb: 0 }, 19 * 3600);
    expect(wallClock(s)).toEqual({ month: 11, day: 3, hour: 1, minute: 0 });
  });
});
