import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPHICS, FLAT_FPS, TierGovernor, cleanGraphics, dueForFrame, minFps, startTier } from '../../src/render/tiers';

/** Feeds the governor `seconds` of frames at `fps`; returns the first step down. */
function run(g: TierGovernor, fps: number, seconds: number, cap: 60 | 30 = 60): string | null {
  for (let t = 0; t < seconds; t += 1 / fps) {
    const down = g.sample(1 / fps, cap);
    if (down) return down;
  }
  return null;
}

describe('graphics settings', () => {
  it('keeps good saved values and replaces junk field by field', () => {
    expect(cleanGraphics({ choice: 'lite', fps: 30, autoTier: 'lite' })).toEqual({ choice: 'lite', fps: 30, autoTier: 'lite' });
    expect(cleanGraphics({ choice: 'ultra', fps: 45, autoTier: 7 })).toEqual(DEFAULT_GRAPHICS);
    expect(cleanGraphics(undefined)).toEqual(DEFAULT_GRAPHICS);
    expect(cleanGraphics({ fps: 30 })).toEqual({ ...DEFAULT_GRAPHICS, fps: 30 });
  });

  it('starts Auto where it ended, but gives the 3D window another try after flat', () => {
    expect(startTier({ ...DEFAULT_GRAPHICS }, null)).toEqual({ tier: 'full', pinned: false });
    expect(startTier({ ...DEFAULT_GRAPHICS, autoTier: 'lite' }, null)).toEqual({ tier: 'lite', pinned: false });
    expect(startTier({ ...DEFAULT_GRAPHICS, autoTier: 'flat' }, null)).toEqual({ tier: 'lite', pinned: false });
  });

  it("pins the player's choice, and ?gfx= over everything", () => {
    expect(startTier({ ...DEFAULT_GRAPHICS, choice: 'flat' }, null)).toEqual({ tier: 'flat', pinned: true });
    expect(startTier({ ...DEFAULT_GRAPHICS, choice: 'flat' }, 'full')).toEqual({ tier: 'full', pinned: true });
    expect(startTier({ ...DEFAULT_GRAPHICS }, 'nonsense')).toEqual({ tier: 'full', pinned: false });
  });
});

describe('Auto quality', () => {
  it('holds full at a steady 60 fps', () => {
    expect(run(new TierGovernor('full'), 60, 30)).toBeNull();
  });

  it('steps full down to lite under 45 fps', () => {
    expect(run(new TierGovernor('full'), 40, 30)).toBe('lite');
  });

  it('only gives up on 3D when lite drops under 20 fps', () => {
    expect(run(new TierGovernor('lite'), 30, 30)).toBeNull();
    expect(run(new TierGovernor('lite'), FLAT_FPS - 4, 30)).toBe('flat');
  });

  it('judges a 30 fps cap against 30, not 60', () => {
    expect(minFps(30)).toBeLessThan(30);
    expect(run(new TierGovernor('full'), 30, 30, 30)).toBeNull();
    expect(run(new TierGovernor('full'), 22, 30, 30)).toBe('lite');
  });

  it('ignores stalls and the first seconds', () => {
    const g = new TierGovernor('full');
    for (let i = 0; i < 20; i++) expect(g.sample(2, 60)).toBeNull(); // tab switches
    expect(run(g, 10, 2.5)).toBeNull(); // still warming up
  });

  it('measures but never steps when switched off', () => {
    const g = new TierGovernor('full', false);
    expect(run(g, 20, 30)).toBeNull();
    expect(g.lastFps).toBeCloseTo(20, 0);
  });
});

describe('frame cap', () => {
  it('draws every refresh at 60 and every second one at 30 on a 60 Hz screen', () => {
    const drawn = (cap: 60 | 30): number => {
      let since = 0;
      let n = 0;
      for (let i = 0; i < 60; i++) {
        since += 1 / 60;
        if (dueForFrame(since, cap)) {
          n++;
          since = 0;
        }
      }
      return n;
    };
    expect(drawn(60)).toBe(60);
    expect(drawn(30)).toBe(30);
  });
});
