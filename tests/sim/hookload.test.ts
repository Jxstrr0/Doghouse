// The hook-load model and the brake handle (src/sim/hookload.ts): each
// formula against a hand-worked number, the brake's spring behaving like a
// drill string, and the brake driving a real tour.

import { describe, expect, it } from 'vitest';
import { RIGS } from '../../src/sim/data';
import {
  blockKlb,
  bhaWeightKlb,
  brakeStep,
  buoyancyFactor,
  feedFtPerSec,
  freeWeightKlb,
  hookLoadKlb,
  overloadWearPct,
  pickedUp,
  releaseFor,
  steelAreaSqIn,
  stretchKlbPerFt,
  stringAirKlb,
  tubeLbPerFt,
  type StringState,
} from '../../src/sim/hookload';
import { act, createTour, step, type Inputs, type TourState } from '../../src/sim/tour';

const single = RIGS.single;
const double = RIGS.double;

describe('hook-load formulas', () => {
  it('buoyancy factor is 1 - MW / 65.5', () => {
    expect(buoyancyFactor(10)).toBeCloseTo(0.8473, 4);
    expect(buoyancyFactor(8.33)).toBeCloseTo(0.8728, 4);
    expect(buoyancyFactor(0)).toBe(1);
  });

  it('weighs pipe and collars from their steel', () => {
    // 4.5 in pipe, 3.826 in bore: 4.41 sq in of steel, 16.2 lb/ft with tool joints (nominal 16.6).
    expect(steelAreaSqIn(4.5, 3.826)).toBeCloseTo(4.407, 3);
    expect(tubeLbPerFt(4.5, 3.826, true)).toBeCloseTo(16.18, 1);
    // 6.25 x 2.25 in collars weigh 91 lb/ft in the tables.
    expect(tubeLbPerFt(6.25, 2.25, false)).toBeCloseTo(90.8, 0);
    // 5 in pipe, 4.276 in bore: 19.5 lb/ft nominal.
    expect(tubeLbPerFt(5, 4.276, true)).toBeCloseTo(19.4, 0);
  });

  it('builds the string from collars up', () => {
    // Shallower than the collars: all collars.
    expect(stringAirKlb(500, 'single', single)).toBeCloseTo((500 * tubeLbPerFt(6.25, 2.25, false)) / 1000, 6);
    // 3,000 ft on the single: 780 ft of collars and 2,220 ft of pipe.
    const air = (780 * tubeLbPerFt(6.25, 2.25, false) + 2220 * tubeLbPerFt(4.5, 3.826, true)) / 1000;
    expect(stringAirKlb(3000, 'single', single)).toBeCloseTo(air, 6);
    expect(freeWeightKlb(3000, 10, 'single', single)).toBeCloseTo(air * buoyancyFactor(10), 6);
    // A rig not listed takes the default BHA and block.
    expect(stringAirKlb(3000, 'unlisted', double)).toBeCloseTo(stringAirKlb(3000, 'double', double), 6);
    expect(blockKlb('unlisted')).toBe(35);
    expect(blockKlb('triple')).toBe(60);
  });

  it("keeps each rig's top weight on bit inside its collars' weight in mud", () => {
    // Weight on bit past the collars puts drill pipe in compression; the BHA
    // is sized so the rig's top weight stays inside 85% of it at 10 ppg.
    expect(single.wobKlb[1]).toBeLessThanOrEqual(bhaWeightKlb(10, 'single') * 0.85);
    expect(double.wobKlb[1]).toBeLessThanOrEqual(bhaWeightKlb(10, 'double') * 0.85);
    expect(RIGS.triple.wobKlb[1]).toBeLessThanOrEqual(bhaWeightKlb(10, 'triple') * 0.85);
  });

  it('hangs each string inside its rig hook load at the rig deepest', () => {
    for (const id of ['single', 'double', 'triple'] as const) {
      const rig = RIGS[id];
      const hanging = hookLoadKlb({ blockKlb: blockKlb(id), freeKlb: freeWeightKlb(rig.maxDepthFt, 9.5, id, rig), wobKlb: 0, dragPct: 0, motion: 'rotating' });
      expect(hanging, id).toBeLessThan(rig.hookLoadKlb);
    }
    // The double has room to pick up with drag even at 12,000 ft.
    const pickUp = hookLoadKlb({ blockKlb: 35, freeKlb: freeWeightKlb(12000, 9.5, 'double', double), wobKlb: 0, dragPct: 10, motion: 'pickUp' });
    expect(pickUp).toBeLessThan(double.hookLoadKlb);
  });

  it('stretches like a bar: k = E A / L', () => {
    // 30,000,000 psi x 4.407 sq in / 3,000 ft = 44 klb per ft.
    expect(stretchKlbPerFt(3000, single)).toBeCloseTo(44.07, 1);
    // Twice the length, half as stiff; never stiffer than 300 ft of pipe.
    expect(stretchKlbPerFt(6000, single)).toBeCloseTo(stretchKlbPerFt(3000, single) / 2, 6);
    expect(stretchKlbPerFt(50, single)).toBe(stretchKlbPerFt(300, single));
  });

  it('lets the block down at 60 ft/min x release squared', () => {
    expect(feedFtPerSec(0)).toBe(0);
    expect(feedFtPerSec(1)).toBeCloseTo(1, 9);
    expect(feedFtPerSec(0.25) * 60).toBeCloseTo(3.75, 9);
    expect(feedFtPerSec(2)).toBe(feedFtPerSec(1));
    for (const r of [0, 0.1, 0.33, 0.8, 1]) expect(releaseFor(feedFtPerSec(r))).toBeCloseTo(r, 9);
  });

  it('reads hook load the way a driller does', () => {
    const base = { blockKlb: 12, freeKlb: 80, dragPct: 10 };
    expect(hookLoadKlb({ ...base, wobKlb: 0, motion: 'rotating' })).toBe(92);
    // Weight on bit comes off the hook.
    expect(hookLoadKlb({ ...base, wobKlb: 30, motion: 'rotating' })).toBe(62);
    // Picking up drags: heavy. Sliding down: light. Slips: the block alone.
    expect(hookLoadKlb({ ...base, wobKlb: 0, motion: 'pickUp' })).toBeCloseTo(100, 9);
    expect(hookLoadKlb({ ...base, wobKlb: 0, motion: 'slackOff' })).toBeCloseTo(12 + 80 * (1 - 0.8 * 0.1), 9);
    expect(hookLoadKlb({ ...base, wobKlb: 0, motion: 'slips' })).toBe(12);
  });

  it('wears the bit for weight past its top only', () => {
    expect(overloadWearPct(50, 50, 100)).toBe(0);
    // 10 klb over for 100 ft: 0.1% per 10 ft per klb.
    expect(overloadWearPct(60, 50, 100)).toBeCloseTo(10, 9);
  });
});

describe('the brake', () => {
  // Soft rock: 900 ft/hr at 40 klb, straight in weight.
  const rop = (w: number): number => (900 * w) / 40 / 3600;
  const base = { dt: 1, stiffKlbPerFt: 44, freeKlb: 80, ropFtPerSec: rop, founderKlb: 50 };

  function hold(s: StringState, release: number, seconds: number, over: Partial<typeof base> = {}): StringState {
    let x = s;
    for (let i = 0; i < seconds; i++) x = brakeStep(x, { ...base, ...over, release });
    return x;
  }

  it('lowers the bit to bottom, then the weight builds', () => {
    const s = pickedUp();
    expect(s.offBottomFt).toBe(5);
    // A brake held set never moves.
    expect(hold(s, 0, 60)).toEqual(s);
    // A quarter off: 3.75 ft/min, so 5 ft takes 80 seconds.
    const s60 = hold(s, 0.25, 60);
    expect(s60.offBottomFt).toBeCloseTo(5 - 3.75, 6);
    expect(s60.wobKlb).toBe(0);
    const s90 = hold(s, 0.25, 90);
    expect(s90.offBottomFt).toBe(0);
    expect(s90.wobKlb).toBeGreaterThan(0);
  });

  it('settles where the drilling rate matches the feed', () => {
    // Feed 3.75 ft/min = 225 ft/hr: at 900 ft/hr per 40 klb that is 10 klb.
    const s = hold({ offBottomFt: 0, wobKlb: 0 }, 0.25, 600);
    expect(s.wobKlb).toBeCloseTo(10, 3);
    // Harder rock (a quarter the rate) stacks four times the weight for the same feed.
    const hard = hold({ offBottomFt: 0, wobKlb: 0 }, 0.25, 1200, { ropFtPerSec: (w) => rop(w) / 4 });
    expect(hard.wobKlb).toBeCloseTo(40, 2);
  });

  it('drills off when the brake is set, and drills off faster in a drilling break', () => {
    const on: StringState = { offBottomFt: 0, wobKlb: 30 };
    const slow = hold(on, 0, 10);
    expect(slow.wobKlb).toBeLessThan(30);
    expect(slow.offBottomFt).toBe(0);
    const brk = hold(on, 0, 10, { ropFtPerSec: (w) => rop(w) * 1.5 });
    expect(brk.wobKlb).toBeLessThan(slow.wobKlb);
  });

  it('stays steady however stiff the string, and never pushes more than the string weighs', () => {
    // A 300 ft string is ten times stiffer than 3,000 ft: still no overshoot past the settled weight.
    const stiff = hold({ offBottomFt: 0, wobKlb: 0 }, 0.25, 600, { stiffKlbPerFt: 440 });
    expect(stiff.wobKlb).toBeCloseTo(10, 3);
    // Fully off with the bit not drilling: the weight climbs to all the string has, and stops.
    const stacked = hold({ offBottomFt: 0, wobKlb: 0 }, 1, 30, { ropFtPerSec: () => 0 });
    expect(stacked.wobKlb).toBe(80);
  });

  it('past the founder point more weight drills no faster, so it keeps climbing', () => {
    // Feed 1,200 ft/hr is past what 50 klb drills (1,125): weight runs on up.
    const s = hold({ offBottomFt: 0, wobKlb: 0 }, releaseFor(1200 / 3600), 600);
    expect(s.wobKlb).toBe(80);
  });
});

describe('the brake in a tour', () => {
  const PUMPING: Inputs = { wobKlb: 0, rpm: 170, gpm: 850, mudTargetPpg: 9.5, chokeOpen: 0 };

  function run(state: TourState, inputs: Inputs, seconds: number): void {
    for (let i = 0; i < seconds; i++) step(state, inputs, 1);
  }

  function deepTour(): TourState {
    // The guided first well, with the toolpush's stops left out: drilling from its start depth.
    const state = createTour('first', 'brake-test');
    return state;
  }

  it('drills with the brake: weight builds, hole is made, and the weight indicator reads it', () => {
    const state = deepTour();
    const start = state.holeDepthFt;
    run(state, { ...PUMPING, brakeRelease: 0.25 }, 120);
    expect(state.live.wobKlb).toBeGreaterThan(5);
    expect(state.holeDepthFt).toBeGreaterThan(start);
    const live = state.live;
    expect(live.hookLoadKlb).toBeCloseTo(live.offBottomKlb - live.wobKlb, 6);
    expect(live.bitOffBottomFt).toBe(0);
  });

  it('a held brake drills off; the fader sets the weight straight, as before', () => {
    const state = deepTour();
    run(state, { ...PUMPING, brakeRelease: 0.3 }, 120);
    const before = state.live.wobKlb;
    run(state, { ...PUMPING, brakeRelease: 0 }, 20);
    expect(state.live.wobKlb).toBeLessThan(before / 2);
    run(state, { ...PUMPING, wobKlb: 35 }, 1);
    expect(state.live.wobKlb).toBe(35);
    expect(state.string.wobKlb).toBe(35);
  });

  it('picks up off bottom for a connection, and the indicator drops to the block in the slips', () => {
    const state = deepTour();
    state.nextConnectionFt = state.holeDepthFt + 2;
    let sawSlips = false;
    for (let i = 0; i < 1200 && state.mode !== 'connection'; i++) step(state, { ...PUMPING, brakeRelease: 0.3 }, 1);
    expect(state.mode).toBe('connection');
    while (state.mode === 'connection') {
      step(state, { ...PUMPING, brakeRelease: 0.3 }, 1);
      if (state.live.hookLoadKlb === blockKlb('single')) sawSlips = true;
    }
    expect(sawSlips).toBe(true);
    // Back drilling, the bit starts a few feet off bottom with no weight on it.
    expect(state.string.offBottomFt).toBeLessThanOrEqual(5);
  });

  it('shut in, the bit is off bottom and the hook holds the whole string', () => {
    const state = deepTour();
    run(state, { ...PUMPING, brakeRelease: 0.3 }, 120);
    act(state, 'shutIn');
    run(state, { ...PUMPING, gpm: 0, brakeRelease: 0.3 }, 5);
    expect(state.live.wobKlb).toBe(0);
    expect(state.live.bitOffBottomFt).toBe(5);
    expect(state.live.hookLoadKlb).toBeCloseTo(state.live.offBottomKlb, 6);
  });

  it('calls out weight past what the bit takes', () => {
    const state = deepTour();
    run(state, { ...PUMPING, rpm: 0, brakeRelease: 0.6 }, 30);
    expect(state.live.wobKlb).toBeGreaterThan(55);
    expect(state.radio.calls.some((c) => c.key === 'radio.overload')).toBe(true);
  });
});
