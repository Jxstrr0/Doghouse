// Stuck pipe (Kelbo, 18 Dec 2026; docs/SIM.md, Stuck pipe): the three ways
// the string sticks, jarring, fishing and the sidetrack, on the practice
// well (the guided and lesson wells never stick).

import { describe, expect, it } from 'vitest';
import tuning from '../../src/data/tuning/stuck.json';
import wellTuning from '../../src/data/tuning/well.json';
import time from '../../src/data/tuning/time.json';
import { lamps } from '../../src/sim/alarms';
import { timeScale } from '../../src/sim/clock';
import { Rng } from '../../src/sim/rng';
import { fishSeconds, jarChance, rollSticking, sidetrackSeconds, stickingPerMinute, type StickingNow, type StuckPipe } from '../../src/sim/stuck';
import { act, createTour, spent, step, type Inputs, type TourState } from '../../src/sim/tour';

const QUIET: StickingNow = { stillMinutes: 0, permeableOverbalancePsi: 0, holePct: 100, saltTightPct: 0, moving: false, pumpsOn: true };
const DRILL: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 9.5, chokeOpen: 0 };

function stuckTour(kind: StuckPipe['kind'] = 'differential', seed = 'stuck'): TourState {
  const t = createTour('practice', seed);
  for (let i = 0; i < 120; i++) step(t, DRILL, 1);
  t.stuck.pipe = { kind, atSeconds: t.seconds, depthFt: Math.round(t.holeDepthFt), hits: 0, jarLeft: 0, fishLeft: 0, sidetrack: false };
  t.stuck.times = 1;
  return t;
}

describe('sticking chances', () => {
  it('differential needs the pipe still past the limit with the overbalance past its limit, and grows with it', () => {
    const s = wellTuning.sticking;
    const over = s.overbalancePsi + tuning.differential.perExtraPsi;
    expect(stickingPerMinute({ ...QUIET, stillMinutes: s.stillMinutes + 1, permeableOverbalancePsi: s.overbalancePsi - 1 }).differential).toBe(0);
    expect(stickingPerMinute({ ...QUIET, stillMinutes: s.stillMinutes, permeableOverbalancePsi: over }).differential).toBe(0);
    expect(stickingPerMinute({ ...QUIET, stillMinutes: s.stillMinutes + 1, permeableOverbalancePsi: over }).differential).toBeCloseTo(2 * tuning.differential.perMinute, 12);
  });

  it('pack-off needs a dirty hole with the pipe moving or the pumps off', () => {
    const p = tuning.packOff;
    const dirty = { ...QUIET, holePct: p.holePct / 2 };
    expect(stickingPerMinute(dirty).packOff).toBe(0); // drilling, pumps on
    expect(stickingPerMinute({ ...dirty, moving: true }).packOff).toBeCloseTo(p.perMinute / 2, 12);
    expect(stickingPerMinute({ ...dirty, pumpsOn: false }).packOff).toBeCloseTo(p.perMinute / 2, 12);
    expect(stickingPerMinute({ ...QUIET, moving: true }).packOff).toBe(0); // a clean hole
  });

  it('salt needs the salt closed past its limit while the pipe moves', () => {
    const s = tuning.salt;
    const tight = s.tightPct + (100 - s.tightPct) / 2;
    expect(stickingPerMinute({ ...QUIET, saltTightPct: tight }).salt).toBe(0);
    expect(stickingPerMinute({ ...QUIET, saltTightPct: tight, moving: true }).salt).toBeCloseTo(s.perMinute / 2, 12);
    expect(stickingPerMinute({ ...QUIET, saltTightPct: s.tightPct, moving: true }).salt).toBe(0);
  });

  it('never sticks with no chance, and sticks about as often as the chance says', () => {
    const rng = Rng.fromSeed('roll');
    for (let i = 0; i < 1000; i++) expect(rollSticking(QUIET, 1, rng)).toBeNull();
    const now = { ...QUIET, moving: true, holePct: 0 };
    const rate = stickingPerMinute(now).packOff;
    let stuck = 0;
    for (let i = 0; i < 20000; i++) if (rollSticking(now, 1, rng) === 'packOff') stuck += 1;
    expect(stuck / 20000).toBeCloseTo(1 - Math.exp(-rate), 2);
  });
});

describe('jarring and fishing', () => {
  it('a jar hit frees with the kind\u2019s chance, fading the longer it sits', () => {
    const pipe: StuckPipe = { kind: 'salt', atSeconds: 0, depthFt: 9000, hits: 0, jarLeft: 0, fishLeft: 0, sidetrack: false };
    expect(jarChance(pipe, 0)).toBeCloseTo(tuning.jar.chance.salt, 12);
    expect(jarChance(pipe, tuning.jar.fadeHours * 3600)).toBeCloseTo(tuning.jar.chance.salt / Math.E, 12);
  });

  it('fishing takes longer deeper; the sidetrack is the whipstock plus the lost section drilled again', () => {
    expect(fishSeconds(10000) - fishSeconds(5000)).toBeCloseTo(5 * tuning.fish.hoursPer1000Ft * 3600, 6);
    expect(sidetrackSeconds()).toBeCloseTo((tuning.sidetrack.hours + tuning.sidetrack.ft / tuning.sidetrack.ftPerHour) * 3600, 6);
  });
});

describe('stuck pipe on a tour', () => {
  it('holds the string: no rotary, no drilling, the pumps still run, DRAG red, the toolpush says so', () => {
    const t = stuckTour();
    const depth = t.holeDepthFt;
    for (let i = 0; i < 60; i++) step(t, DRILL, 1);
    expect(t.holeDepthFt).toBe(depth);
    expect(t.live.rpm).toBe(0);
    expect(t.live.gpm).toBeGreaterThan(0);
    expect(lamps(t).drag).toBe('danger');
  });

  it('jars until free, each hit taking its minutes, and drills on after', () => {
    const t = stuckTour('salt');
    let hits = 0;
    while (t.stuck.pipe && hits < 50) {
      expect(act(t, 'jar')).toBe(true);
      expect(act(t, 'jar')).toBe(false); // one hit at a time
      for (let i = 0; i < tuning.jar.minutes * 60; i++) step(t, DRILL, 1);
      hits += 1;
    }
    expect(t.stuck.pipe).toBeNull();
    expect(t.radio.calls.some((c) => c.key === 'radio.jarFree')).toBe(true);
    const depth = t.holeDepthFt;
    for (let i = 0; i < 120; i++) step(t, DRILL, 1);
    expect(t.holeDepthFt).toBeGreaterThan(depth);
  });

  it('fishing runs on the crew\u2019s clock, costs the tools, and either gets the fish or sidetracks with a new bit', () => {
    const outcomes = new Set<string>();
    // Two seeds picked to show both endings (f-1 gets the fish, f-2 sidetracks):
    // each plays up to a day and a half of game time a second at a time.
    for (const seed of ['f-1', 'f-2']) {
      const t = stuckTour('differential', seed);
      const before = spent(t);
      const bits = t.bit.count;
      const depth = t.stuck.pipe!.depthFt;
      expect(act(t, 'fish')).toBe(true);
      expect(timeScale(t, 'normal')).toBe(time.crew.casing);
      expect(spent(t) - before).toBeGreaterThanOrEqual(tuning.fish.dollars);
      const start = t.seconds;
      for (let i = 0; i < 200 * 3600 && t.stuck.pipe; i++) step(t, { ...DRILL, wobKlb: 0, rpm: 0 }, 1);
      expect(t.stuck.pipe).toBeNull();
      if (t.stuck.sidetracks > 0) {
        outcomes.add('sidetrack');
        expect(t.seconds - start).toBeCloseTo(fishSeconds(depth) + sidetrackSeconds(), -1);
        expect(t.bit.count).toBe(bits + 1);
        expect(t.stuck.dollars).toBe(tuning.fish.dollars + tuning.sidetrack.dollars);
      } else {
        outcomes.add('fish');
        expect(t.seconds - start).toBeCloseTo(fishSeconds(depth), -1);
        expect(t.bit.count).toBe(bits);
        expect(t.stuck.dollars).toBe(tuning.fish.dollars);
      }
    }
    expect(outcomes).toEqual(new Set(['fish', 'sidetrack']));
  });

  it('can\u2019t jar or fish shut in, but the kill still circulates', () => {
    const t = stuckTour();
    act(t, 'shutIn');
    expect(act(t, 'jar')).toBe(false);
    expect(act(t, 'fish')).toBe(false);
    step(t, { wobKlb: 0, rpm: 0, gpm: 126, mudTargetPpg: 9.5, chokeOpen: 1 }, 1);
    expect(t.live.gpm).toBeGreaterThan(0);
  });

  it('a stuck connection waits until the string is free', () => {
    const t = stuckTour();
    t.mode = 'connection';
    t.modeSecondsLeft = 60;
    for (let i = 0; i < 300; i++) step(t, DRILL, 1);
    expect(t.mode).toBe('connection');
    expect(t.modeSecondsLeft).toBe(60);
  });

  it('never sticks on the guided well, even sitting still in a dirty hole', () => {
    const t = createTour('first', 'still');
    t.hole.cuttingsPct = 90;
    for (let i = 0; i < 4 * 3600; i++) step(t, { wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: 9.5, chokeOpen: 0 }, 1);
    expect(t.stuck.times).toBe(0);
  });

  it('sticks on the practice well when the pumps sit off in a dirty hole', () => {
    const t = createTour('practice', 'dirty');
    for (let i = 0; i < 120; i++) step(t, DRILL, 1);
    let tries = 0;
    while (!t.stuck.pipe && tries < 6 * 3600) {
      t.hole.cuttingsPct = 90;
      step(t, { wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: 9.5, chokeOpen: 0 }, 1);
      tries += 1;
    }
    expect(t.stuck.pipe?.kind).toBe('packOff');
    expect(t.radio.calls.some((c) => c.key === 'radio.stuckPackOff')).toBe(true);
  });
});
