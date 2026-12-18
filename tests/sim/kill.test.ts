import { describe, expect, it } from 'vitest';
import { advance, timeScale } from '../../src/sim/clock';
import { createColumn } from '../../src/sim/column';
import { layerAt } from '../../src/sim/data';
import {
  advanceKill,
  kickGrade,
  makeKillSheet,
  scheduleTargetPsi,
  slowRateGpm,
  startKill,
  takeSlowRate,
  type KickRecord,
  type KillSheet,
} from '../../src/sim/kill';
import { act, createTour, geometryOf, getWell, kickReport, step, type Inputs, type TourState } from '../../src/sim/tour';
import { forecastTruth, trueLayerAt } from '../../src/sim/truth';

const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 11.5, chokeOpen: 0 };

/** Puts the bit at a depth with the truth set to the forecast, casing set above, and a fresh slow rate. */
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
  state.scr = takeSlowRate(mudPpg, depthFt);
}

/** Plan v2's worked example: 8,000 ft, 10.5 ppg, SIDPP 300 psi, P_SCR 600 psi. */
function workedSheet(): KillSheet {
  return makeKillSheet({
    atSeconds: 0,
    depthFt: 8000,
    sidppPsi: 300,
    sicpPsi: 450,
    gainBbl: 8,
    mudPpg: 10.5,
    scr: { psi: 600, mudPpg: 10.5, depthFt: 8000 },
    stringBbl: 142.1,
    annulusBbl: 401,
    shoeFt: 4000,
    shoePpg: 14,
  });
}

/** Takes a kick in the pay sand with the pumps off, shuts in, and waits for the kill sheet. */
function kickAndShutIn(seed: string): { s: TourState; sheet: KillSheet; still: Inputs } {
  const s = createTour('practice', seed);
  placeAt(s, 4650, 10.9);
  s.mode = 'td'; // pumps off, the sand flowing
  const still: Inputs = { ...GOOD, wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: 10.9 };
  for (let i = 0; i < 3600 && s.pit.influxBbl < 5; i++) step(s, still, 1);
  s.mode = 'drilling';
  act(s, 'shutIn');
  for (let i = 0; i < 900 && !s.killSheet; i++) step(s, still, 1);
  if (!s.killSheet) throw new Error('no kill sheet');
  return { s, sheet: s.killSheet, still };
}

/**
 * Circulates at the kill rate with a driller who moves the choke a little
 * each second to keep the drillpipe gauge on the schedule. Starts with the
 * choke where it holds the casing pressure as the pumps come up.
 */
function circulate(s: TourState, mudPpg: number, until: () => boolean): void {
  let choke = 0.45;
  for (let i = 0; i < 6 * 3600 && !until(); i++) {
    step(s, { ...GOOD, wobKlb: 0, rpm: 0, gpm: slowRateGpm(), mudTargetPpg: mudPpg, chokeOpen: choke }, 1);
    const target = s.live.killTargetPsi;
    if (target !== null && i > 5) choke = Math.min(1, Math.max(0, choke + 0.0001 * (s.live.sppPsi - target)));
  }
}

/**
 * Waits for the pits to reach kill weight with the pumps off. Gas migrating
 * up pushes both gauges up meanwhile, so the driller bleeds a little through
 * the choke whenever the drillpipe climbs 50 psi past its shut-in reading
 * (plan v2: the volumetric method, run on the drillpipe gauge).
 */
function weightUp(s: TourState, sheet: KillSheet, still: Inputs): void {
  for (let i = 0; i < 2 * 3600 && s.mud.ppg < sheet.mixPpg - 0.001; i++) {
    const bleed = s.live.sidppPsi > sheet.sidppPsi + 50 ? 0.03 : 0;
    step(s, { ...still, mudTargetPpg: sheet.mixPpg, chokeOpen: bleed }, 1);
  }
}

/** Stops the pumps, shuts the choke and waits for the gauges to settle. */
function stopAndRead(s: TourState, mudPpg: number): void {
  for (let i = 0; i < 600; i++) step(s, { ...GOOD, wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: mudPpg, chokeOpen: 0 }, 1);
}

/**
 * If both gauges read after kill mud is round but the drillpipe is heavy
 * enough, the toolpush calls it trapped pressure: bleed through the choke.
 * If the gauges still read a little after kill mud is round (the shut-in
 * reading was taken a touch early, say), the toolpush puts up a new kill
 * sheet: weight up to it and circulate once more, by the book.
 */
function finishKill(s: TourState, still: Inputs): void {
  // Trapped pressure (the choke shut on the pumps' friction): bleed it off.
  if (s.kill?.phase === 'check' && s.radio.calls.some((c) => c.key === 'radio.trapped')) {
    const mud = s.killSheet?.mixPpg ?? s.mud.ppg;
    for (let i = 0; i < 20; i++) step(s, { ...still, mudTargetPpg: mud, chokeOpen: 0.1 }, 1);
    stopAndRead(s, mud);
  }
  for (let tries = 0; tries < 2 && s.kill?.phase !== 'dead'; tries++) {
    const sheet = s.killSheet;
    if (!sheet || s.kill) return;
    weightUp(s, sheet, still);
    circulate(s, sheet.mixPpg, () => s.kill?.phase === 'check');
    stopAndRead(s, sheet.mixPpg);
  }
}

describe('the kill sheet (plan v2 worked example)', () => {
  it('fills in KMW, ICP, FCP and the strokes', () => {
    const k = workedSheet();
    expect(k.killPpg).toBeCloseTo(11.22, 2);
    expect(k.mixPpg).toBeCloseTo(11.3, 9);
    expect(k.icpPsi).toBe(900);
    expect(k.fcpPsi).toBeCloseTo(646, 0);
    expect(k.strokesToBit).toBeCloseTo(1421, 0);
    expect(k.strokesBitToSurface).toBeCloseTo(4010, 0);
    // MAASP from a 14 ppg shoe at 4,000 ft: with 10.5 and with kill mud.
    expect(k.maaspPsi).toBeCloseTo(728, 0);
    expect(k.maaspKillPsi).toBeCloseTo(561.6, 1);
  });

  it('takes slow pump rates at 30 strokes a minute, 126 gpm', () => {
    expect(slowRateGpm()).toBeCloseTo(126, 9);
    expect(takeSlowRate(11.3, 4500).psi).toBeGreaterThan(takeSlowRate(11.3, 2000).psi);
  });

  it('drops the drillpipe schedule in a straight line from ICP to FCP, then holds FCP (wait and weight)', () => {
    const k = workedSheet();
    const kill = startKill(k, 11.3, 0);
    expect(kill.method).toBe('waitWeight');
    expect(scheduleTargetPsi(k, kill)).toBe(900);
    expect(advanceKill(kill, k, 71.05, 11.3)).toEqual([]); // half the string
    expect(scheduleTargetPsi(k, kill)).toBeCloseTo((900 + k.fcpPsi) / 2, 6);
    expect(advanceKill(kill, k, 71.05, 11.3)).toEqual(['killMudAtBit']);
    expect(scheduleTargetPsi(k, kill)).toBeCloseTo(k.fcpPsi, 6);
    expect(advanceKill(kill, k, 401, 11.3)).toEqual(['killMudAtSurface']);
    expect(kill.phase).toBe('check');
    expect(scheduleTargetPsi(k, kill)).toBeNull();
  });

  it('holds ICP for the first circulation, then runs the second on the same schedule (driller\'s method)', () => {
    const k = workedSheet();
    const kill = startKill(k, 10.5, 0);
    expect(kill.method).toBe('drillers');
    advanceKill(kill, k, 142.1, 10.5);
    expect(scheduleTargetPsi(k, kill)).toBe(900); // no ICP-to-FCP drop with old mud
    expect(advanceKill(kill, k, 401, 10.5)).toEqual(['kickOut']);
    expect(kill.phase).toBe('weightUp');
    // Still pumping old mud: nothing changes.
    expect(advanceKill(kill, k, 10, 10.8)).toEqual([]);
    expect(advanceKill(kill, k, 1, 11.3)).toEqual(['secondCirculation']);
    expect(kill.circulation).toBe(2);
    advanceKill(kill, k, 141.1, 11.3);
    expect(scheduleTargetPsi(k, kill)).toBeCloseTo(k.fcpPsi, 6);
    expect(advanceKill(kill, k, 401, 11.3)).toEqual(['killMudAtSurface']);
  });

  it('grades a kick by its size, the casing pressure and how it ended', () => {
    const base: KickRecord = {
      shutInAt: 0, sizeBbl: 6, sidppPsi: 100, sicpPsi: 150, maxCasingPsi: 200, maaspPsi: 500,
      method: 'waitWeight', deadAt: 100, openedAt: 200, openedLive: false,
    };
    expect(kickGrade(base)).toBe('good');
    expect(kickGrade({ ...base, sizeBbl: 15 })).toBe('fair');
    expect(kickGrade({ ...base, deadAt: null })).toBe('fair');
    expect(kickGrade({ ...base, sizeBbl: 26 })).toBe('writeUp');
    expect(kickGrade({ ...base, maxCasingPsi: 501 })).toBe('writeUp');
    expect(kickGrade({ ...base, openedLive: true })).toBe('writeUp');
  });
});

describe('kills in the tour (by-the-book bot)', () => {
  it('kills the pay sand kick by wait and weight', { timeout: 30_000 }, () => {
    const { s, sheet, still } = kickAndShutIn('ww');
    expect(sheet.gainBbl).toBeGreaterThan(4);
    expect(sheet.mixPpg).toBeCloseTo(11.3, 9);
    expect(s.radio.calls.some((c) => c.key === 'radio.shutInRead')).toBe(true);
    // Weight the pits up with the pumps off, bleeding to hold the drillpipe, then one circulation.
    weightUp(s, sheet, still);
    circulate(s, sheet.mixPpg, () => s.kill?.phase === 'check');
    expect(s.kill?.method).toBe('waitWeight');
    stopAndRead(s, sheet.mixPpg);
    finishKill(s, still);
    expect(s.kill?.phase).toBe('dead');
    expect(s.live.sidppPsi).toBeLessThan(5);
    expect(s.live.casingPsi).toBeLessThan(5);
    const keys = s.radio.calls.map((c) => c.key);
    for (const key of ['radio.killStartWW', 'radio.killMudAtBit', 'radio.killMudAtSurface', 'radio.wellDead']) expect(keys).toContain(key);
    expect(act(s, 'openUp')).toBe(true);
    // Opened up dead: the pit totals are zeroed, so KICK goes dark.
    expect(s.pit.gainBbl).toBe(0);
    expect(s.pit.shownBbl).toBe(0);
    const [report] = kickReport(s);
    expect(report?.kick.method).toBe('waitWeight');
    expect(report?.kick.deadAt).not.toBeNull();
    expect(report?.kick.maxCasingPsi).toBeLessThan(report?.kick.maaspPsi ?? 0);
    expect(report?.grade).toBe('good');
  });

  it('kills it by the driller\'s method: kick out with old mud, then kill mud', { timeout: 30_000 }, () => {
    const { s, sheet, still } = kickAndShutIn('drillers');
    circulate(s, 10.9, () => s.kill?.phase === 'weightUp');
    expect(s.kill?.method).toBe('drillers');
    expect(s.live.kickInHoleBbl).toBeLessThan(0.5);
    // Pumps off, weight up, then the second circulation.
    weightUp(s, sheet, still);
    circulate(s, sheet.mixPpg, () => s.kill?.phase === 'check');
    expect(s.kill?.circulation).toBe(2);
    stopAndRead(s, sheet.mixPpg);
    finishKill(s, still);
    expect(s.kill?.phase).toBe('dead');
    const keys = s.radio.calls.map((c) => c.key);
    for (const key of ['radio.killStartDrillers', 'radio.kickOut', 'radio.secondCirculation', 'radio.killMudAtSurface']) expect(keys).toContain(key);
  });

  it('coaches a driller who starts the pumps with the choke shut', () => {
    const { s, sheet } = kickAndShutIn('coach');
    for (let i = 0; i < 30; i++) step(s, { ...GOOD, wobKlb: 0, rpm: 0, gpm: slowRateGpm(), mudTargetPpg: 10.9, chokeOpen: 0.1 }, 1);
    expect(s.live.casingPsi).toBeGreaterThan(sheet.sicpPsi + 50);
    expect(s.radio.calls.some((c) => c.key === 'radio.killStartHigh')).toBe(true);
  });

  it('says to bleed when migrating gas pushes the drillpipe up while waiting on kill mud', () => {
    const { s, sheet, still } = kickAndShutIn('bleed');
    for (let i = 0; i < 1800 && s.live.sidppPsi < sheet.sidppPsi + 110; i++) step(s, still, 1);
    expect(s.live.sidppPsi).toBeGreaterThan(sheet.sidppPsi + 100);
    expect(s.radio.calls.some((c) => c.key === 'radio.bleed')).toBe(true);
  });

  it('records a kick opened up live as a write-up', () => {
    const { s } = kickAndShutIn('live');
    const gain = s.pit.gainBbl;
    act(s, 'openUp');
    // Opened up live, the gain still stands.
    expect(s.pit.gainBbl).toBe(gain);
    const [report] = kickReport(s);
    expect(report?.kick.openedLive).toBe(true);
    expect(report?.grade).toBe('writeUp');
  });

  it('runs a kill circulation at 30x and waits on kill mud at 60x once the pressures are read', () => {
    const { s, still } = kickAndShutIn('clock');
    step(s, still, 1);
    expect(timeScale(s, 'normal')).toBe(60);
    step(s, { ...still, gpm: slowRateGpm(), chokeOpen: 0.45 }, 1);
    expect(timeScale(s, 'normal')).toBe(30);
    // A deep well's 300-minute circulation still plays in 6 real minutes: 50x.
    s.killSheet = { ...s.killSheet!, strokesToBit: 3000, strokesBitToSurface: 6000 };
    expect(timeScale(s, 'normal')).toBeCloseTo(50, 9);
  });
});

describe('kick pacing and slow rates', () => {
  it('a pay sand kick drilled with 10.9 ppg mud reaches 10 bbl in 30 to 90 real seconds', () => {
    const s = createTour('practice', 'pace');
    placeAt(s, 4600, 10.9);
    const light: Inputs = { ...GOOD, mudTargetPpg: 10.9 };
    let real = 0;
    while (s.pit.gainBbl < 10 && real < 300) {
      advance(s, light, 0.5, 'normal');
      real += 0.5;
    }
    expect(real).toBeGreaterThanOrEqual(30);
    expect(real).toBeLessThanOrEqual(90);
  });

  it('retakes the slow pump rate on a connection after 500 ft', () => {
    const s = createTour('practice', 'scr');
    placeAt(s, 2000, 10.4);
    s.scr = takeSlowRate(10.4, 1400);
    s.nextConnectionFt = 2005;
    for (let i = 0; i < 600 && s.mode !== 'connection'; i++) step(s, { ...GOOD, mudTargetPpg: 10.4 }, 1);
    for (let i = 0; i < 600 && s.mode === 'connection'; i++) step(s, { ...GOOD, mudTargetPpg: 10.4 }, 1);
    expect(s.scr.depthFt).toBeCloseTo(2005, 0);
    expect(s.radio.calls.some((c) => c.key === 'radio.scr')).toBe(true);
  });
});

describe('a zone barely over the mud', () => {
  it('gets a kill sheet for the kick fluid in the hole, though the gauges read almost nothing', () => {
    const s = createTour('practice', 'balanced');
    placeAt(s, 4650, 10.9);
    // Mud a hair under the sand's true pore pressure: a slow, steady flow.
    const pore = trueLayerAt(s.truth.layers, 4640).porePpg;
    const mudPpg = pore - 0.004;
    placeAt(s, 4650, mudPpg);
    s.mode = 'td';
    const still: Inputs = { ...GOOD, wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: mudPpg };
    for (let i = 0; i < 6 * 3600 && s.live.kickInHoleBbl < 1; i++) step(s, still, 1);
    expect(s.live.kickInHoleBbl).toBeGreaterThanOrEqual(1);
    s.mode = 'drilling';
    act(s, 'shutIn');
    for (let i = 0; i < 900 && !s.killSheet; i++) step(s, still, 1);
    expect(s.live.sidppPsi + s.live.casingPsi).toBeLessThanOrEqual(5); // drilling.json shutIn.deadWithinPsi: "dead" by the gauges alone
    // The toolpush still puts up a sheet, on mud mixed up to the next step, to circulate it out.
    expect(s.killSheet).not.toBeNull();
    expect(s.killSheet!.mixPpg).toBeGreaterThan(mudPpg);
  });
});
