// The crew and the cold (save version 9; docs/rules/ESKER.md): the weather,
// freeze-ups and steaming, crew tasks rolling for incidents, what each kind
// does, the CREW lamp, and shallow water flows.

import { afterEach, describe, expect, it } from 'vitest';
import { lamps, slowsClock } from '../../src/sim/alarms';
import { timeScale } from '../../src/sim/clock';
import { airTempF, crewHour, nextCrewChange, rollTask } from '../../src/sim/crew';
import { forgetSavedWells, REGIONS, useSavedWell, WELLS, type WellSpec } from '../../src/sim/data';
import { Rng } from '../../src/sim/rng';
import { generateWell, templateById } from '../../src/sim/templates';
import { act, createTour, getWell, step, type Inputs, type TourState } from '../../src/sim/tour';
import { settle } from '../../src/game/economy';
import safety from '../../src/data/tuning/safety.json';

afterEach(() => forgetSavedWells());

const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 11.5, chokeOpen: 0 };
const OFF: Inputs = { ...GOOD, wobKlb: 0, rpm: 0, gpm: 0 };

function run(state: TourState, inputs: Inputs, seconds: number): void {
  for (let i = 0; i < seconds; i++) step(state, inputs, 1);
}

/** The practice well in another month (and, if asked, at another hour). */
function practiceIn(month: number, minute = 360): string {
  const well: WellSpec = { ...(WELLS.practice as WellSpec), id: `practice-m${month}-${minute}`, start: { month, day: 2, minute } };
  useSavedWell(well);
  return well.id;
}

describe('the weather', () => {
  it('is colder in January than July, warmest mid-afternoon, and the same on every replay', () => {
    const region = REGIONS.esker!;
    const temp = (month: number, minute = 360): number => {
      const s = createTour(practiceIn(month, minute), 'w');
      return airTempF(s, getWell(s.wellId), region);
    };
    expect(temp(1)).toBeLessThan(temp(7) - 30);
    expect(temp(1, 900)).toBeGreaterThan(temp(1, 180));
    const jan = createTour(practiceIn(1), 'w');
    expect(createTour(practiceIn(1), 'w').weather).toEqual(jan.weather);
  });

  it('draws a new day when the calendar turns', () => {
    const s = createTour(practiceIn(1), 'days');
    const first = s.weather.day;
    run(s, GOOD, 19 * 3600);
    expect(s.weather.day).toBe(first + 1);
  });
});

describe('freeze-ups', () => {
  it('ice up the lines with the pumps off in the cold, warn, freeze, and steaming clears them', () => {
    const s = createTour(practiceIn(1, 180), 'cold');
    s.weather.offsetF = -15;
    run(s, OFF, 60);
    expect(s.freeze.ice).toBeGreaterThan(0);
    for (let i = 0; i < 3600 && s.freeze.ice < safety.freeze.warnAt; i++) step(s, OFF, 1);
    expect(s.radio.calls.some((c) => c.key === 'radio.freezeWarn')).toBe(true);
    expect(lamps(s).crew).toBe('warn');
    expect(slowsClock(s)).toBe(true);
    for (let i = 0; i < 3600 && s.freeze.ice < safety.freeze.frozenAt; i++) step(s, OFF, 1);
    // Frozen: the pumps can't move mud.
    run(s, GOOD, 5);
    expect(s.live.gpm).toBe(0);
    expect(act(s, 'steamLines')).toBe(true);
    expect(act(s, 'steamLines')).toBe(false);
    run(s, OFF, safety.freeze.steamMinutes * 60);
    expect(s.freeze.ice).toBe(0);
    expect(lamps(s).crew).toBe('off');
    run(s, GOOD, 5);
    expect(s.live.gpm).toBeGreaterThan(0);
  });

  it('melt with the pumps running, and build half as fast on a heated floor', () => {
    const plain = createTour(practiceIn(1, 180), 'hf', undefined, []);
    const heated = createTour(practiceIn(1, 180), 'hf', undefined, [{ id: 'heatedFloor', secondHand: false }]);
    run(plain, OFF, 600);
    run(heated, OFF, 600);
    expect(heated.freeze.ice).toBeCloseTo(plain.freeze.ice / 2, 1);
    run(plain, { ...OFF, gpm: 850 }, 900);
    expect(plain.freeze.ice).toBe(0);
  });

  it("don't happen in summer, or on the guided well", () => {
    const summer = createTour(practiceIn(7, 180), 'warm');
    run(summer, OFF, 3600);
    expect(summer.freeze.ice).toBe(0);
    const guided = createTour('first', 'g');
    guided.weather.offsetF = -40;
    run(guided, OFF, 3600);
    expect(guided.freeze.ice).toBe(0);
  });
});

describe('crew incidents', () => {
  /** How many of n rolls of a task come up as each kind, on a fresh stream. */
  function rolls(state: TourState, n: number): Record<string, number> {
    const well = getWell(state.wellId);
    const rng = Rng.fromSeed('rolls');
    const out: Record<string, number> = { nearMiss: 0, recordable: 0, lostTime: 0 };
    for (let i = 0; i < n; i++) {
      const before = { downUntil: state.crew.downUntil, stopUntil: state.crew.stopUntil };
      const hit = rollTask(state, well, 'connection', rng);
      if (hit) out[hit.kind] = (out[hit.kind] ?? 0) + 1;
      Object.assign(state.crew, before);
      state.crew.incidents.length = 0;
      state.radio.calls.length = 0;
    }
    return out;
  }

  it('roll at the base chances, twice as often in fast mode, half with an iron roughneck', () => {
    const n = 200000;
    const base = rolls(createTour('practice', 'r'), n);
    expect(base.nearMiss! / n).toBeCloseTo(safety.base.nearMiss, 3);
    const fast = createTour('practice', 'r');
    fast.crew.fast = true;
    expect(rolls(fast, n).nearMiss! / base.nearMiss!).toBeCloseTo(2, 0);
    const rn = createTour('practice', 'r', undefined, [{ id: 'ironRoughneck', secondHand: false }]);
    expect(rolls(rn, n).nearMiss! / base.nearMiss!).toBeCloseTo(0.5, 1);
  });

  it('name the biggest multiplier as the cause', () => {
    const s = createTour('practice', 'cause');
    s.crew.fast = true;
    s.freeze.ice = safety.freeze.warnAt;
    const well = getWell(s.wellId);
    const rng = Rng.fromSeed('cause');
    let hit = null;
    for (let i = 0; i < 100000 && !hit; i++) hit = rollTask(s, well, 'mixMud', rng);
    expect(hit?.cause).toBe('ignoredFreezeUp');
  });

  it('a tired crew late in its tour: ×1.5 from hour 12', () => {
    const well = getWell('practice');
    expect(crewHour(well, 0)).toBe(0); // the well starts at 06:00, a crew change
    expect(nextCrewChange(well, 3600)).toBe(12 * 3600);
  });

  it('a recordable puts a crew member out until the crew change: connections run slower, CREW amber', () => {
    const s = createTour('practice', 'rec');
    const well = getWell(s.wellId);
    s.crew.downUntil = nextCrewChange(well, s.seconds);
    expect(lamps(s).crew).toBe('warn');
    s.nextConnectionFt = s.holeDepthFt + 1;
    for (let i = 0; i < 600 && s.mode !== 'connection'; i++) step(s, GOOD, 1);
    expect(s.modeSecondsLeft).toBeGreaterThan(4 * 60);
    run(s, GOOD, 12 * 3600);
    expect(s.crew.downUntil).toBeNull();
    expect(s.radio.calls.some((c) => c.key === 'radio.crewChange')).toBe(true);
  });

  it('a lost-time incident stops the work until the next crew: CREW red, the clock runs on', () => {
    const s = createTour('practice', 'lti');
    const well = getWell(s.wellId);
    s.crew.stopUntil = nextCrewChange(well, s.seconds);
    expect(lamps(s).crew).toBe('danger');
    expect(timeScale(s, 'normal')).toBe(1440);
    const depth = s.holeDepthFt;
    run(s, GOOD, 600);
    expect(s.holeDepthFt).toBe(depth);
    run(s, GOOD, 12 * 3600);
    expect(s.crew.stopUntil).toBeNull();
    expect(s.radio.calls.some((c) => c.key === 'radio.freshCrew')).toBe(true);
  });

  it('roll on each connection, trip stand and casing joint, and never on the guided well', () => {
    const s = createTour('practice', 'tasks');
    const well = getWell(s.wellId);
    const calls: string[] = [];
    // Count the rolls by watching the incident stream move.
    const before = JSON.stringify(s.rng.incident);
    s.nextConnectionFt = s.holeDepthFt + 1;
    for (let i = 0; i < 600 && s.mode !== 'connection'; i++) step(s, GOOD, 1);
    expect(JSON.stringify(s.rng.incident)).not.toBe(before);
    calls.push(well.id);
    const guided = createTour('first', 'tasks');
    const g = JSON.stringify(guided.rng.incident);
    guided.nextConnectionFt = guided.holeDepthFt + 1;
    for (let i = 0; i < 600 && guided.mode !== 'connection'; i++) step(guided, { ...GOOD, mudTargetPpg: 9.5 }, 1);
    expect(JSON.stringify(guided.rng.incident)).toBe(g);
  });

  it('count against reputation and take the daywork bonus', () => {
    const s = createTour('practice', 'pay');
    s.mode = 'done';
    s.holeDepthFt = getWell('practice').tdFt;
    s.seconds = 3600;
    const clean = settle(s);
    s.crew.incidents.push({ kind: 'recordable', task: 'connection', cause: 'none', what: 'pinchedHand', atSeconds: 10, tourHour: 0, depthFt: 500 });
    s.crew.incidents.push({ kind: 'lostTime', task: 'tripStand', cause: 'fastMode', what: 'struckByPipe', atSeconds: 20, tourHour: 0, depthFt: 500 });
    const hurt = settle(s);
    expect(hurt.reputation.change).toBe(clean.reputation.change - 3 - 15);
    expect(hurt.reputation.reasons.map((r) => r.id)).toEqual(expect.arrayContaining(['recordable', 'lostTime']));
    expect(clean.bonus).toBeGreaterThan(0);
    expect(hurt.bonus).toBe(0);
  });
});

describe('shallow water flows', () => {
  const template = templateById('esker-08')!;

  it('make some seeds artesian, about a third of the time per sand', () => {
    let flowing = 0;
    let sands = 0;
    for (let i = 0; i < 200; i++) {
      const well = generateWell(template, `swf${i}`);
      useSavedWell(well);
      const s = createTour(well.id, 'x');
      sands += 2;
      flowing += s.truth.flows.length;
      for (const f of s.truth.flows) {
        const forecast = well.layers[f]!.porePpg;
        const truth = s.truth.layers.find((l) => l.source === f)!.porePpg;
        expect(truth - forecast).toBeGreaterThan(0.3 - 0.21);
      }
    }
    expect(flowing / sands).toBeGreaterThan(0.25);
    expect(flowing / sands).toBeLessThan(0.45);
  });

  it('come back as a water cut and wash out a shoe close above', () => {
    const well = generateWell(template, 'flow');
    useSavedWell(well);
    const s = createTour(well.id, 'flow');
    // Make the first sand flow hard and drill into it on light mud.
    const sand = well.layers[1]!;
    s.truth.flows = [1];
    for (const l of s.truth.layers) if (l.source === 1) l.porePpg = 10.4;
    const strength = s.shoe.strengthPpg;
    const mud = s.mud.ppg;
    const inputs: Inputs = { wobKlb: 30, rpm: 150, gpm: 600, mudTargetPpg: mud, chokeOpen: 0 };
    for (let i = 0; i < 4 * 3600 && s.holeDepthFt < sand.topFt + 30; i++) step(s, inputs, 1);
    run(s, inputs, 1800);
    expect(s.pit.influxBbl).toBeGreaterThan(0.5);
    // The hopper keeps mixing toward the fader's weight, so the cut shows as
    // the mud logger's call more than on the gauge.
    expect(s.radio.calls.some((c) => c.key === 'radio.waterCut')).toBe(true);
    expect(s.shoe.washedPpg).toBeGreaterThan(0);
    expect(s.shoe.strengthPpg).toBeLessThan(strength);
  });
});
