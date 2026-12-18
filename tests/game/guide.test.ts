// The guided first tour: a player who does what the toolpush says sees each
// moment once, in order, and the well's numbers stay as the lesson needs.

import { describe, expect, it } from 'vitest';
import { advance } from '../../src/sim/clock';
import { slowRateGpm } from '../../src/sim/kill';
import { act, createTour, getWell, type Inputs, type TourState } from '../../src/sim/tour';
import { forecastTruth } from '../../src/sim/truth';
import { createGuide, dueGuide, GUIDE_ORDER, showGuide, type GuideId, type GuideState } from '../../src/game/guide';

const DRILL: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 9.5, chokeOpen: 0 };
const STILL: Inputs = { ...DRILL, wobKlb: 0, rpm: 0, gpm: 0 };

/** Runs the clock as main.ts does, stopping when a moment comes due. */
function runUntilGuide(s: TourState, g: GuideState, inputs: () => Inputs, maxRealS: number): GuideId | null {
  for (let real = 0; real < maxRealS; real += 0.1) {
    advance(s, inputs(), 0.1, 'normal');
    const id = dueGuide(s, g);
    if (id) {
      showGuide(g, id);
      return id;
    }
  }
  return null;
}

describe('the guided well', () => {
  it('is exactly as forecast, every seed', () => {
    const well = getWell('first');
    for (const seed of ['a', 'b', 'c']) expect(createTour('first', seed).truth).toEqual(forecastTruth(well));
  });

  it('is not guided on the practice well', () => {
    expect(createGuide(createTour('practice', 'x'))).toBeNull();
  });
});

describe('the guided first tour, played by the book', () => {
  it('stops at the first connection, the drilling break, the gain, the kill sheet and the dead well', { timeout: 60_000 }, () => {
    const s = createTour('first', 'guide');
    const g = createGuide(s)!;
    const seen: GuideId[] = [];
    const carryOn = (): void => {
      g.showing = null;
    };

    // 1. First connection, a few seconds in.
    seen.push(runUntilGuide(s, g, () => DRILL, 30)!);
    expect(s.mode).toBe('connection');
    carryOn();

    // 2. The drilling break: the toolpush asks for a flow check.
    seen.push(runUntilGuide(s, g, () => DRILL, 300)!);
    expect(s.holeDepthFt).toBeGreaterThanOrEqual(1812);
    act(s, 'flowCheck');
    carryOn();

    // 3. The flow check sees flow: hold Shut in.
    seen.push(runUntilGuide(s, g, () => STILL, 300)!);
    expect(s.flowCheck.sawFlow).toBe(true);
    act(s, 'shutIn');
    carryOn();

    // 4. The kill sheet is up.
    seen.push(runUntilGuide(s, g, () => STILL, 600)!);
    const sheet = s.killSheet!;
    expect(sheet.mixPpg).toBeCloseTo(10.0, 9);
    expect(sheet.sidppPsi).toBeGreaterThan(20);
    expect(sheet.sidppPsi).toBeLessThan(120);
    carryOn();

    // Wait and weight: weight up, then pump kill mud with a driller who
    // moves the choke to hold the schedule.
    let choke = 0.45;
    const mix = sheet.mixPpg;
    for (let i = 0; i < 20_000 && s.mud.ppg < mix - 0.001; i++) {
      const bleed = s.live.sidppPsi > sheet.sidppPsi + 50 ? 0.03 : 0;
      advance(s, { ...STILL, mudTargetPpg: mix, chokeOpen: bleed }, 0.1, 'normal');
    }
    const pumping = (): Inputs => {
      const target = s.live.killTargetPsi;
      if (target !== null) choke = Math.min(1, Math.max(0, choke + 0.0001 * (s.live.sppPsi - target)));
      return { ...STILL, gpm: slowRateGpm(), mudTargetPpg: mix, chokeOpen: choke };
    };
    for (let i = 0; i < 40_000 && s.kill?.phase !== 'check'; i++) advance(s, pumping(), 0.1, 'normal');
    expect(s.kill?.phase).toBe('check');

    // 5. Pumps off and the choke slammed shut, as the status line says: that
    // traps the pumps' friction pressure, and the toolpush says to bleed it
    // (not a new kill sheet). Bled off, the well reads dead.
    const shut = { ...STILL, mudTargetPpg: mix };
    let trapped = false;
    for (let i = 0; i < 3000 && !trapped; i++) {
      advance(s, shut, 0.1, 'normal');
      trapped = s.radio.calls.some((l) => l.key === 'radio.trapped');
      expect(s.radio.calls.some((l) => l.key === 'radio.killNotDead')).toBe(false);
    }
    expect(trapped).toBe(true);
    for (let i = 0; i < 100; i++) advance(s, { ...shut, chokeOpen: 0.1 }, 0.1, 'normal');
    seen.push(runUntilGuide(s, g, () => shut, 300)!);
    expect(s.kill?.phase).toBe('dead');

    expect(seen).toEqual([...GUIDE_ORDER]);
    expect(dueGuide(s, g)).toBeNull();
  });

  it('skips the gain moment for a driller who shuts in first', () => {
    const s = createTour('first', 'early');
    const g = createGuide(s)!;
    g.seen.push('connection', 'flowCheck');
    // Into the sand, then straight to shut-in without a flow check.
    for (let i = 0; i < 6000 && s.holeDepthFt < 1830; i++) advance(s, DRILL, 0.1, 'normal');
    act(s, 'shutIn');
    let id: GuideId | null = null;
    for (let i = 0; i < 6000 && !id; i++) {
      advance(s, STILL, 0.1, 'normal');
      id = dueGuide(s, g);
    }
    expect(id).toBe('killSheet');
    showGuide(g, id!);
    expect(g.seen).toContain('gain');
  });
});

describe('the brake moment (landscape cab, milestone 9)', () => {
  it('shows once, the first time the brake holds the weight while drilling', () => {
    const s = createTour('first', 'guide-brake');
    const g = createGuide(s) as GuideState;
    expect(dueGuide(s, g)).toBeNull(); // the fader holds the weight: nothing to say
    expect(dueGuide(s, g, true)).toBe('brake');
    showGuide(g, 'brake');
    expect(g.seen).toEqual(['brake']); // it marks no other moment seen
    g.showing = null;
    expect(dueGuide(s, g, true)).toBeNull();
  });

  it('still comes after the other moments, for a player who turns the phone later', () => {
    const s = createTour('first', 'guide-brake-late');
    const g = createGuide(s) as GuideState;
    showGuide(g, 'connection');
    g.showing = null;
    expect(dueGuide(s, g, true)).toBe('brake');
  });
});
