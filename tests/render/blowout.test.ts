// Kelbo's rule for the blowout scene (17 Dec 2026): the crew clears the floor,
// and the rig catches fire only once everyone is out.

import { describe, expect, it } from 'vitest';
import { CREW, allOffAt, alongPath, blowoutLook, blowoutTimes, crewAt, offAt, pathLength, type Vec3 } from '../../src/render/blowout';
import type { LostReason } from '../../src/sim/tour';

const reasons: LostReason[] = ['bop', 'openFlow', 'underground'];

describe('blowout scene', () => {
  it('measures and walks a path', () => {
    const path: Vec3[] = [[0, 0, 0], [3, 0, 0], [3, 4, 0]];
    expect(pathLength(path)).toBeCloseTo(7);
    expect(alongPath(path, 1.5)).toEqual([1.5, 0, 0]);
    expect(alongPath(path, 5)).toEqual([3, 2, 0]);
    expect(alongPath(path, 99)).toEqual([3, 4, 0]);
  });

  it('never shows fire while anyone is still on the rig', () => {
    for (const reason of reasons) {
      for (let t = 0; t <= 40; t += 0.05) {
        const look = blowoutLook(reason, t);
        if (look.fire > 0) {
          const crew = crewAt(t);
          expect(crew.every((c) => c.off), `${reason} at ${t.toFixed(2)} s`).toBe(true);
        }
      }
    }
  });

  it('starts the fire after the last hand is off, even with a slow crew', () => {
    const slow = CREW.map((m) => ({ ...m, reactS: m.reactS + 20 }));
    const times = blowoutTimes('openFlow', slow);
    expect(times.fireAt).not.toBeNull();
    expect(times.fireAt!).toBeGreaterThan(Math.max(...slow.map(offAt)));
    expect(blowoutLook('openFlow', allOffAt(slow) - 0.01, slow).fire).toBe(0);
  });

  it('sprays first and burns for a surface blowout', () => {
    for (const reason of ['bop', 'openFlow'] as const) {
      const times = blowoutTimes(reason);
      expect(times.sprayAt).not.toBeNull();
      expect(times.sprayAt!).toBeLessThan(times.allOff);
      expect(times.cardAt).toBeGreaterThan(times.fireAt!);
      expect(blowoutLook(reason, times.cardAt).fire).toBe(1);
    }
  });

  it('clears the rig with no spray or fire for an underground blowout', () => {
    const times = blowoutTimes('underground');
    expect(times.sprayAt).toBeNull();
    expect(times.fireAt).toBeNull();
    expect(times.cardAt).toBeGreaterThan(times.allOff);
    expect(blowoutLook('underground', 60)).toEqual({ spray: 0, fire: 0, smoke: 0 });
    expect(crewAt(times.allOff + 0.01).every((c) => c.off)).toBe(true);
  });

  it('has everyone standing still before they react', () => {
    for (const c of crewAt(0)) expect(c.running).toBe(false);
  });
});
