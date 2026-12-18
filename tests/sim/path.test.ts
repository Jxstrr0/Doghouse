// Directional wells (docs/rules/FIREWEED.md): the path's geometry, the
// weight of a column lying in a lateral, friction, torque and weight
// transfer, hole cleaning by inclination, and a tour on a hand-made lateral.

import { afterEach, describe, expect, it } from 'vitest';
import tuning from '../../src/data/tuning/path.json';
import { annulusHydrostaticPsi, annulusLayout, createColumn, stringHydrostaticPsi, type Geometry } from '../../src/sim/column';
import { forgetSavedWells, useSavedWell } from '../../src/sim/data';
import { horizontalSchedule, scheduleTargetPsi, type Kill } from '../../src/sim/kill';
import {
  bitLayerTvd,
  bitRpm,
  createPath,
  curveFt,
  curveRadiusFt,
  drillPath,
  frictionKlb,
  incAt,
  landingTvdFt,
  mdAtTvd,
  minAnnularVelocity,
  openFtBetween,
  plannedIncAt,
  plannedTdFt,
  plannedTvdAt,
  profileOf,
  setSliding,
  stringLoads,
  torqueKftLb,
  tvdAt,
  wobLossKlb,
  type PathPlan,
  type Profile,
} from '../../src/sim/path';
import { bitTvd, createTour, step, type Inputs, type TourState } from '../../src/sim/tour';
import { LATERAL } from './helpers/lateral';

afterEach(() => forgetSavedWells());

const PLAN: PathPlan = { kopFt: 7284, burPer100Ft: 8, lateralFt: 10000 };

/** A path drilled straight down to the KOP, round the curve on plan, then flat. */
function drilledTo(md: number, plan: PathPlan = PLAN): Profile {
  const path = createPath(0);
  let at = 0;
  while (at < md) {
    const ft = Math.min(31, md - at);
    // Steer onto the plan: the inclination the plan has at the end of this stretch.
    path.incDeg = plannedIncAt(plan, at);
    const want = plannedIncAt(plan, at + ft);
    path.slide = { yieldPer100Ft: ((want - path.incDeg) / ft) * 100, ft: 0 };
    path.toolface = 'high';
    drillPath(path, at, ft);
    at += ft;
  }
  return profileOf(path, md) as Profile;
}

describe('the planned path', () => {
  it('builds a quarter circle of radius 5,729.6 / BUR', () => {
    expect(curveRadiusFt(8)).toBeCloseTo(716.2, 1);
    expect(curveFt(PLAN)).toBeCloseTo(1125, 0);
    expect(landingTvdFt(PLAN)).toBeCloseTo(8000, 0);
    // The rules page's example: 7,284 + 1,125 + 10,000.
    expect(plannedTdFt(PLAN)).toBeCloseTo(18409, 0);
  });

  it('is vertical above the KOP, a circle in the curve and flat in the lateral', () => {
    expect(plannedTvdAt(PLAN, 5000)).toBe(5000);
    expect(plannedIncAt(PLAN, 5000)).toBe(0);
    const halfway = PLAN.kopFt + curveFt(PLAN) / 2;
    expect(plannedIncAt(PLAN, halfway)).toBeCloseTo(45, 6);
    expect(plannedTvdAt(PLAN, halfway)).toBeCloseTo(PLAN.kopFt + curveRadiusFt(8) * Math.SQRT1_2, 6);
    expect(plannedIncAt(PLAN, 12000)).toBe(90);
    expect(plannedTvdAt(PLAN, 12000)).toBeCloseTo(landingTvdFt(PLAN), 6);
  });
});

describe('the path as drilled', () => {
  it('gives MD back as TVD on a vertical well', () => {
    expect(tvdAt(null, 4321)).toBe(4321);
    expect(incAt(null, 4321)).toBe(0);
    expect(mdAtTvd(null, 3000, 5000)).toBe(3000);
    expect(openFtBetween(null, 1000, 1200, 1100, 5000)).toBe(100);
  });

  it('follows the plan closely when steered onto it, with a survey every 93 ft', () => {
    const p = drilledTo(10000);
    expect(p.bitTvd).toBeCloseTo(landingTvdFt(PLAN), -1);
    expect(p.bitInc).toBeCloseTo(90, 6);
    expect(tvdAt(p, 6000)).toBeCloseTo(6000, 6);
    expect(tvdAt(p, 7800)).toBeCloseTo(plannedTvdAt(PLAN, 7800), -1);
    for (let i = 1; i < p.stations.length; i++) {
      expect(p.stations[i]!.md - p.stations[i - 1]!.md).toBeGreaterThanOrEqual(tuning.surveyEveryFt - 1e-9);
    }
    // Where a depth meets the hole nearest the bit: in the curve for anything above the lateral.
    const r = curveRadiusFt(8);
    expect(mdAtTvd(p, 7800, 10000)).toBeCloseTo(PLAN.kopFt + r * Math.asin((7800 - PLAN.kopFt) / r), -1);
    expect(mdAtTvd(p, 9000, 10000)).toBe(10000);
  });

  it('builds at the motor\'s yield sliding, holds rotating in the curve and sags rotating in the lateral', () => {
    const path = createPath(7000);
    setSliding(path, true, 0);
    drillPath(path, 7000, 100);
    expect(path.incDeg).toBeCloseTo(tuning.slideYieldPer100Ft, 6);
    expect(path.slidFt).toBe(100);
    setSliding(path, false, 0);
    drillPath(path, 7100, 100);
    expect(path.incDeg).toBeCloseTo(tuning.slideYieldPer100Ft, 6);
    path.incDeg = 90;
    drillPath(path, 7200, 100);
    expect(path.incDeg).toBeCloseTo(90 - tuning.rotateDropPer100Ft, 6);
    // Low side drops.
    path.toolface = 'low';
    setSliding(path, true, 0);
    drillPath(path, 7300, 50);
    expect(path.incDeg).toBeCloseTo(90 - tuning.rotateDropPer100Ft - tuning.slideYieldPer100Ft / 2, 6);
  });

  it('draws each slide\'s yield once, within the noise', () => {
    const path = createPath(7000);
    setSliding(path, true, 1);
    expect(path.slide!.yieldPer100Ft).toBeCloseTo(tuning.slideYieldPer100Ft * (1 + tuning.slideYieldNoise), 6);
    setSliding(path, true, -1);
    expect(path.slide!.yieldPer100Ft).toBeCloseTo(tuning.slideYieldPer100Ft * (1 + tuning.slideYieldNoise), 6);
  });

  it('counts open hole along a lateral, only the 500 ft nearest the bit', () => {
    const p = drilledTo(12000);
    const flat = p.bitTvd;
    expect(openFtBetween(p, flat - 20, flat + 20, 7000, 12000)).toBeCloseTo(tuning.influxOpenFtMax, 0);
    expect(openFtBetween(p, flat - 20, flat + 20, 7000, 12000, 5000)).toBeGreaterThan(3500);
  });

  it('moves the rock by the dip over the departure', () => {
    const path = createPath(8000, 0.6);
    path.tvdFt = 8000;
    path.departFt = 10000;
    expect(bitLayerTvd(path, 18000)).toBeCloseTo(8000 - 10000 * Math.tan((0.6 * Math.PI) / 180), 6);
    expect(bitLayerTvd(null, 5000)).toBe(5000);
  });
});

describe('a column lying in a lateral', () => {
  it('weighs only its vertical height on the bottom', () => {
    const p = drilledTo(14000);
    const geo: Geometry = { depthFt: 14000, stringBblPerFt: 0.0178, annulusBblPerFt: 0.0501, profile: p };
    const col = createColumn(geo, 11);
    const layout = annulusLayout(col, geo);
    expect(annulusHydrostaticPsi(layout, 14000, p)).toBeCloseTo(0.052 * 11 * p.bitTvd, 3);
    expect(stringHydrostaticPsi(col, geo)).toBeCloseTo(0.052 * 11 * p.bitTvd, 3);
    // Vertical: the same mud weighs its full length.
    const vertical: Geometry = { ...geo, profile: null };
    expect(stringHydrostaticPsi(createColumn(vertical, 11), vertical)).toBeCloseTo(0.052 * 11 * 14000, 3);
  });
});

describe('friction, torque and weight transfer', () => {
  it('matches the rules page: a 10,000 ft lateral of 5 in pipe in 11 ppg mud drags 49 klb in water-based mud', () => {
    const p = drilledTo(18409);
    const loads = stringLoads(p, 18409, 0, () => 19.5);
    const bf = 1 - 11 / 65.5;
    // The lateral lies flat; the curve adds a little.
    expect(loads.openKlb * bf).toBeGreaterThan(162);
    expect(frictionKlb({ casedKlb: 0, openKlb: 10000 * 0.0195, buoyancy: bf, oilMud: false, cuttingsPct: 0 })).toBeCloseTo(48.7, 0);
    expect(frictionKlb({ casedKlb: 0, openKlb: 10000 * 0.0195, buoyancy: bf, oilMud: true, cuttingsPct: 0 })).toBeCloseTo(32.4, 0);
    // A 25% cuttings bed adds half again.
    expect(frictionKlb({ casedKlb: 0, openKlb: 10000 * 0.0195, buoyancy: bf, oilMud: false, cuttingsPct: 25 })).toBeCloseTo(73.1, 0);
    // A vertical string lies on nothing.
    expect(stringLoads(null, 8000, 0, () => 19.5)).toEqual({ axialKlb: 156, casedKlb: 0, openKlb: 0 });
  });

  it('loses all of the friction from the bit sliding, a tenth of it rotating', () => {
    expect(wobLossKlb(40, false)).toBe(40);
    expect(wobLossKlb(40, true)).toBeCloseTo(4, 9);
  });

  it('turns friction and bit weight into torque', () => {
    // 49 klb at 5/24 ft is 10.1 kft-lb; 30 klb on an 8.75 in bit adds 1.8.
    expect(torqueKftLb({ frictionKlb: 48.6, pipeOdIn: 5, wobKlb: 0, bitIn: 8.75 })).toBeCloseTo(10.1, 1);
    expect(torqueKftLb({ frictionKlb: 0, pipeOdIn: 5, wobKlb: 30, bitIn: 8.75 })).toBeCloseTo(1.82, 2);
  });

  it('turns the bit with the motor', () => {
    expect(bitRpm(0, 600, true)).toBe(150);
    expect(bitRpm(120, 600, true)).toBe(270);
    expect(bitRpm(120, 600, false)).toBe(120);
  });
});

describe('hole cleaning by inclination', () => {
  it('asks 120 ft/min vertical, 200 in the 30 to 60 degree band and 180 in the lateral', () => {
    expect(minAnnularVelocity(0)).toBe(120);
    expect(minAnnularVelocity(29)).toBe(120);
    expect(minAnnularVelocity(45)).toBe(200);
    expect(minAnnularVelocity(90)).toBe(180);
  });
});

describe('the kill schedule on a horizontal well', () => {
  it('breaks at the KOP and the end of the curve, from ICP to FCP', () => {
    const plan = PLAN;
    const md = 12000;
    const tvd = landingTvdFt(plan);
    const scr = { psi: 600, mudPpg: 11, depthFt: md };
    const points = horizontalSchedule(
      { depthFt: md, tvdFt: tvd, sidppPsi: 300, scr, bends: [{ md: plan.kopFt, tvd: plan.kopFt }, { md: plan.kopFt + curveFt(plan), tvd }] },
      900,
      650,
      2000,
    );
    expect(points[0]).toEqual({ strokes: 0, psi: 900 });
    expect(points[points.length - 1]).toEqual({ strokes: 2000, psi: 650 });
    // At the KOP, kill mud has done most of its work: SIDPP x (1 - 7,284 / 8,000) is left.
    const kop = points[1]!;
    expect(kop.psi).toBeCloseTo(300 * (1 - plan.kopFt / tvd) + 600 + (50 * plan.kopFt) / md, 6);
    // In the lateral only friction is left to add: the line climbs to FCP.
    const eob = points[2]!;
    expect(eob.psi).toBeLessThan(650);
    const sheet = { icpPsi: 900, fcpPsi: 650, strokesToBit: 2000, schedule: points } as never;
    const kill: Kill = { method: 'waitWeight', circulation: 1, phase: 'circulating', strokes: kop.strokes, startedAt: 0, coachedAt: 0 };
    expect(scheduleTargetPsi(sheet, kill)).toBeCloseTo(kop.psi, 6);
  });
});

describe('a tour on a lateral', () => {
  const ROTATE: Inputs = { wobKlb: 30, rpm: 120, gpm: 600, mudTargetPpg: 11.2, chokeOpen: 0 };
  const SLIDE: Inputs = { ...ROTATE, wobKlb: 40, rpm: 0 };
  const IDLE: Inputs = { ...ROTATE, wobKlb: 0, rpm: 0, gpm: 0 };

  function play(t: TourState, inputs: Inputs, seconds: number): void {
    for (let i = 0; i < seconds; i++) {
      step(t, t.mode === 'connection' ? IDLE : inputs, 1);
    }
  }

  it('slides to build angle with the rotary at zero, and holds it rotating', () => {
    useSavedWell(LATERAL);
    const t = createTour('lateral-test', 'path-1');
    expect(t.path).not.toBeNull();
    play(t, ROTATE, 300);
    expect(t.live.incDeg).toBe(0);
    play(t, SLIDE, 600);
    expect(t.live.sliding).toBe(true);
    expect(t.live.ropFtHr).toBeGreaterThan(100);
    const built = t.live.incDeg;
    expect(built).toBeGreaterThan(5);
    expect(t.live.tvdFt).toBeLessThan(t.holeDepthFt);
    play(t, ROTATE, 300);
    expect(t.live.sliding).toBe(false);
    expect(t.live.incDeg).toBeCloseTo(built, 6);
  });

  it('reads the ECD against TVD, not measured depth', () => {
    useSavedWell(LATERAL);
    const t = createTour('lateral-test', 'path-2');
    play(t, SLIDE, 3000);
    // Pumping adds friction on top of the mud weight, never takes it away.
    expect(t.live.ecdPpg).toBeGreaterThan(11.2);
    expect(t.live.ecdPpg).toBeLessThan(11.6);
    expect(t.live.bhpPsi / (0.052 * t.live.tvdFt)).toBeCloseTo(t.live.ecdPpg, 6);
  });

  it('loses weight to drag sliding in the lateral', () => {
    useSavedWell(LATERAL);
    const t = createTour('lateral-test', 'path-3');
    play(t, SLIDE, 7200);
    expect(t.live.incDeg).toBeGreaterThan(60);
    expect(t.live.frictionKlb).toBeGreaterThan(3);
    expect(t.live.bitWobKlb).toBeCloseTo(Math.max(0, t.live.wobKlb - t.live.frictionKlb), 6);
  });

  it('stalls the top drive past its torque limit and starts again once the torque is down', () => {
    useSavedWell(LATERAL);
    const t = createTour('lateral-test', 'path-4');
    play(t, SLIDE, 7200);
    expect(t.stalled).toBe(false);
    // A filthy hole: the bed roughens the hole until the torque passes the triple's 30 kft-lb.
    t.hole.cuttingsPct = 3000;
    play(t, ROTATE, 2);
    expect(t.stalled).toBe(true);
    expect(t.live.rpm).toBe(0);
    expect(t.radio.calls.some((c) => c.key === 'radio.stall')).toBe(true);
    t.hole.cuttingsPct = 0;
    play(t, ROTATE, 2);
    expect(t.stalled).toBe(false);
    expect(t.live.rpm).toBe(ROTATE.rpm);
  });

  it('counts lateral footage in the target zone, and takes a kick there from only the hole near the bit', () => {
    const kicking = { ...LATERAL, layers: LATERAL.layers.map((l) => (l.target ? { ...l, porePpg: 11.5 } : l)) };
    useSavedWell(kicking);
    const t = createTour('lateral-test', 'path-6');
    // Hold the mud heavy enough while landing (slide to 88 degrees), then rotate along the lateral.
    for (let i = 0; i < 300 && (t.path?.incDeg ?? 0) < 88; i++) play(t, { ...SLIDE, mudTargetPpg: 12 }, 60);
    expect(t.live.incDeg).toBeGreaterThan(85);
    play(t, { ...ROTATE, mudTargetPpg: 12 }, 1800);
    expect(t.path!.lateralFt).toBeGreaterThan(300);
    expect(t.path!.inZoneFt).toBeGreaterThan(0);
    // Now let the mud come down: the target shale kicks, and the pit shows it.
    t.mud.ppg = 11.2;
    const before = t.pit.influxBbl;
    play(t, { ...ROTATE, mudTargetPpg: 11.2 }, 3600);
    expect(t.pit.influxBbl).toBeGreaterThan(before);
  });

  it('keeps a vertical well vertical', () => {
    const t = createTour('practice', 'path-5');
    expect(t.path).toBeNull();
    play(t, { wobKlb: 30, rpm: 150, gpm: 800, mudTargetPpg: 9.5, chokeOpen: 0 }, 600);
    expect(bitTvd(t)).toBe(t.holeDepthFt);
    expect(t.live.frictionKlb).toBe(0);
  });
});
